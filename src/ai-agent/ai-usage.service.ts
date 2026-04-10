import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { estimateCostUsd } from './ai-usage.constants';
import { brDayjs } from '../common/utils/date';

export interface TrackUsageParams {
  tenantId: string;
  conversationId?: string;
  model: string;
  usage: {
    promptTokens?: number;
    completionTokens?: number;
    cacheWriteTokens?: number;
    cacheReadTokens?: number;
    totalTokens?: number;
  };
  stage?: string;
  machineType?: string;
}

export interface UsageLimitResult {
  allowed: boolean;
  currentTokens: number;
  currentCostUsd: number;
  tokenLimit: number | null;
  graceLimit: number | null;
  graceExceeded: boolean;
}

@Injectable()
export class AiUsageService {
  private readonly logger = new Logger(AiUsageService.name);

  constructor(private prisma: PrismaService) {}

  async trackUsage(params: TrackUsageParams): Promise<void> {
    const { tenantId, conversationId, model, usage, stage, machineType } =
      params;

    const promptTokens = usage.promptTokens ?? 0;
    const completionTokens = usage.completionTokens ?? 0;
    const cacheWriteTokens = usage.cacheWriteTokens ?? 0;
    const cacheReadTokens = usage.cacheReadTokens ?? 0;
    const totalTokens = usage.totalTokens ?? promptTokens + completionTokens;

    const estimatedCostUsd = estimateCostUsd(model, {
      promptTokens,
      completionTokens,
      cacheWriteTokens,
      cacheReadTokens,
    });

    const { periodStart, periodEnd } = this.getCurrentPeriod();

    await this.prisma.$transaction([
      this.prisma.aiUsageLog.create({
        data: {
          tenantId,
          conversationId,
          model,
          promptTokens,
          completionTokens,
          cacheWriteTokens,
          cacheReadTokens,
          totalTokens,
          estimatedCostUsd,
          stage,
          machineType,
        },
      }),
      this.prisma.tenantAiUsage.upsert({
        where: {
          tenantId_periodStart: { tenantId, periodStart },
        },
        create: {
          tenantId,
          periodStart,
          periodEnd,
          totalTokens,
          totalCostUsd: estimatedCostUsd,
        },
        update: {
          totalTokens: { increment: totalTokens },
          totalCostUsd: { increment: estimatedCostUsd },
        },
      }),
    ]);
  }

  async checkLimit(tenantId: string): Promise<UsageLimitResult> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { aiTokenLimit: true, aiGracePeriodPct: true },
    });

    if (!tenant || !tenant.aiTokenLimit) {
      return {
        allowed: true,
        currentTokens: 0,
        currentCostUsd: 0,
        tokenLimit: null,
        graceLimit: null,
        graceExceeded: false,
      };
    }

    const { periodStart } = this.getCurrentPeriod();
    const monthlyUsage = await this.prisma.tenantAiUsage.findUnique({
      where: {
        tenantId_periodStart: { tenantId, periodStart },
      },
    });

    const currentTokens = monthlyUsage?.totalTokens ?? 0;
    const currentCostUsd = monthlyUsage?.totalCostUsd ?? 0;
    const tokenLimit = tenant.aiTokenLimit;
    const gracePct = tenant.aiGracePeriodPct ?? 10;
    const graceLimit = Math.floor(tokenLimit * (1 + gracePct / 100));

    const graceExceeded = currentTokens >= graceLimit;
    const limitReached = currentTokens >= tokenLimit;

    // Mark limitReachedAt if just crossed
    if (limitReached && monthlyUsage && !monthlyUsage.limitReachedAt) {
      await this.prisma.tenantAiUsage.update({
        where: { id: monthlyUsage.id },
        data: { limitReachedAt: new Date() },
      });
    }

    return {
      allowed: !graceExceeded,
      currentTokens,
      currentCostUsd,
      tokenLimit,
      graceLimit,
      graceExceeded,
    };
  }

  async getMonthlyUsage(tenantId: string, date?: Date) {
    const { periodStart } = this.getCurrentPeriod(date);
    return this.prisma.tenantAiUsage.findUnique({
      where: {
        tenantId_periodStart: { tenantId, periodStart },
      },
    });
  }

  async getMonthlySummary(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { aiTokenLimit: true, aiGracePeriodPct: true },
    });

    const { periodStart, periodEnd } = this.getCurrentPeriod();
    const usage = await this.prisma.tenantAiUsage.findUnique({
      where: {
        tenantId_periodStart: { tenantId, periodStart },
      },
    });

    const tokenLimit = tenant?.aiTokenLimit ?? null;
    const gracePct = tenant?.aiGracePeriodPct ?? 10;

    return {
      periodStart,
      periodEnd,
      totalTokens: usage?.totalTokens ?? 0,
      totalCostUsd: usage?.totalCostUsd ?? 0,
      tokenLimit,
      graceLimit: tokenLimit
        ? Math.floor(tokenLimit * (1 + gracePct / 100))
        : null,
      usagePercent: tokenLimit
        ? Math.round(((usage?.totalTokens ?? 0) / tokenLimit) * 100)
        : null,
      limitReachedAt: usage?.limitReachedAt ?? null,
    };
  }

  async getDailyBreakdown(tenantId: string, date?: Date) {
    const { periodStart, periodEnd } = this.getCurrentPeriod(date);

    const logs = await this.prisma.aiUsageLog.groupBy({
      by: ['createdAt'],
      where: {
        tenantId,
        createdAt: { gte: periodStart, lt: periodEnd },
      },
      _sum: {
        totalTokens: true,
        estimatedCostUsd: true,
        promptTokens: true,
        completionTokens: true,
        cacheReadTokens: true,
        cacheWriteTokens: true,
      },
      _count: true,
    });

    // Aggregate by day manually since groupBy on date is tricky
    const raw = await this.prisma.$queryRaw<
      Array<{
        day: Date;
        total_tokens: bigint;
        total_cost: number;
        call_count: bigint;
      }>
    >`
      SELECT 
        DATE(created_at) as day,
        SUM(total_tokens)::bigint as total_tokens,
        SUM(estimated_cost_usd)::float as total_cost,
        COUNT(*)::bigint as call_count
      FROM ai_usage_logs
      WHERE tenant_id = ${tenantId}
        AND created_at >= ${periodStart}
        AND created_at < ${periodEnd}
      GROUP BY DATE(created_at)
      ORDER BY day
    `;

    return raw.map((row) => ({
      day: row.day,
      totalTokens: Number(row.total_tokens),
      totalCostUsd: row.total_cost,
      callCount: Number(row.call_count),
    }));
  }

  async getTopConversations(tenantId: string, limit = 10) {
    const { periodStart, periodEnd } = this.getCurrentPeriod();

    const raw = await this.prisma.$queryRaw<
      Array<{
        conversation_id: string;
        total_tokens: bigint;
        total_cost: number;
        call_count: bigint;
      }>
    >`
      SELECT 
        conversation_id,
        SUM(total_tokens)::bigint as total_tokens,
        SUM(estimated_cost_usd)::float as total_cost,
        COUNT(*)::bigint as call_count
      FROM ai_usage_logs
      WHERE tenant_id = ${tenantId}
        AND created_at >= ${periodStart}
        AND created_at < ${periodEnd}
        AND conversation_id IS NOT NULL
      GROUP BY conversation_id
      ORDER BY total_cost DESC
      LIMIT ${limit}
    `;

    return raw.map((row) => ({
      conversationId: row.conversation_id,
      totalTokens: Number(row.total_tokens),
      totalCostUsd: row.total_cost,
      callCount: Number(row.call_count),
    }));
  }

  async updateLimit(tenantId: string, tokenLimit: number | null) {
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { aiTokenLimit: tokenLimit },
    });
  }

  private getCurrentPeriod(date?: Date) {
    const now = date ? brDayjs(date) : brDayjs();
    const periodStart = now.startOf('month').toDate();
    const periodEnd = now.endOf('month').add(1, 'millisecond').toDate();
    return { periodStart, periodEnd };
  }
}
