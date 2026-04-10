import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateClientSubscriptionDto } from './dto/client-subscription.dto';
import { brDayjs } from '../common/utils/date';

@Injectable()
export class ClientSubscriptionService {
  private readonly logger = new Logger(ClientSubscriptionService.name);

  constructor(private prisma: PrismaService) {}

  async create(tenantId: string, dto: CreateClientSubscriptionDto) {
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { id: dto.planId, tenantId, isActive: true },
      include: { items: true },
    });

    if (!plan)
      throw new NotFoundException('Plano de assinatura não encontrado');

    // Check if client already has an active subscription for this plan
    const existing = await this.prisma.clientSubscription.findFirst({
      where: {
        tenantId,
        clientId: dto.clientId,
        planId: dto.planId,
        status: { in: ['ACTIVE', 'PENDING'] },
      },
    });

    if (existing) {
      throw new BadRequestException(
        'Cliente já possui uma assinatura ativa para este plano',
      );
    }

    const startDate = dto.startDate
      ? brDayjs(dto.startDate).toDate()
      : new Date();
    const nextBillingDate = brDayjs(startDate).add(1, 'month').toDate();

    const subscription = await this.prisma.clientSubscription.create({
      data: {
        tenantId,
        clientId: dto.clientId,
        planId: dto.planId,
        status: 'ACTIVE',
        startDate,
        nextBillingDate,
      },
      include: {
        plan: { include: { items: { include: { service: true } } } },
        client: true,
      },
    });

    // Create first billing
    await this.prisma.subscriptionPayment.create({
      data: {
        clientSubscriptionId: subscription.id,
        amount: plan.price,
        status: 'PENDING',
        billingPeriodStart: startDate,
        billingPeriodEnd: nextBillingDate,
      },
    });

    return subscription;
  }

  async findAll(
    tenantId: string,
    filters?: { clientId?: string; status?: string },
  ) {
    const where: any = { tenantId };
    if (filters?.clientId) where.clientId = filters.clientId;
    if (filters?.status) where.status = filters.status;

    return this.prisma.clientSubscription.findMany({
      where,
      include: {
        plan: { include: { items: { include: { service: true } } } },
        client: { select: { id: true, name: true, phone: true } },
        _count: { select: { usage: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(tenantId: string, id: string) {
    const sub = await this.prisma.clientSubscription.findFirst({
      where: { id, tenantId },
      include: {
        plan: { include: { items: { include: { service: true } } } },
        client: true,
        usage: {
          include: {
            appointment: { select: { id: true, code: true, startAt: true } },
          },
          orderBy: { usedAt: 'desc' },
        },
        payments: { orderBy: { createdAt: 'desc' } },
      },
    });

    if (!sub) throw new NotFoundException('Assinatura não encontrada');
    return sub;
  }

  async cancel(tenantId: string, id: string) {
    const sub = await this.prisma.clientSubscription.findFirst({
      where: { id, tenantId, status: { in: ['ACTIVE', 'PENDING'] } },
    });

    if (!sub) throw new NotFoundException('Assinatura ativa não encontrada');

    return this.prisma.clientSubscription.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
      },
      include: { plan: true, client: true },
    });
  }

  // ── Verificar saldo de sessões do mês ──────────────────────────

  async getUsageBalance(tenantId: string, subscriptionId: string) {
    const sub = await this.prisma.clientSubscription.findFirst({
      where: { id: subscriptionId, tenantId },
      include: {
        plan: { include: { items: { include: { service: true } } } },
      },
    });

    if (!sub) throw new NotFoundException('Assinatura não encontrada');

    // Count usage for current billing period
    const periodStart = brDayjs(sub.startDate).startOf('month').toDate();
    const periodEnd = brDayjs(sub.startDate).endOf('month').toDate();

    const usageCount = await this.prisma.subscriptionUsage.groupBy({
      by: ['serviceId'],
      where: {
        clientSubscriptionId: subscriptionId,
        usedAt: { gte: periodStart, lte: periodEnd },
      },
      _count: true,
    });

    const usageMap = new Map(usageCount.map((u) => [u.serviceId, u._count]));

    return sub.plan.items.map((item) => ({
      serviceId: item.serviceId,
      serviceName: item.service.name,
      sessionsPerMonth: sub.plan.isUnlimited ? null : item.sessionsPerMonth,
      usedThisMonth: usageMap.get(item.serviceId) || 0,
      remaining: sub.plan.isUnlimited
        ? null
        : (item.sessionsPerMonth || 0) - (usageMap.get(item.serviceId) || 0),
      isUnlimited: sub.plan.isUnlimited,
    }));
  }

  // ── Verificar se cliente tem assinatura ativa para um serviço ──

  async getActiveSubscriptionForService(
    tenantId: string,
    clientId: string,
    serviceId: string,
  ) {
    const sub = await this.prisma.clientSubscription.findFirst({
      where: {
        tenantId,
        clientId,
        status: 'ACTIVE',
        plan: {
          items: { some: { serviceId } },
        },
      },
      include: {
        plan: { include: { items: { include: { service: true } } } },
      },
    });

    if (!sub) return null;

    const planItem = sub.plan.items.find((i) => i.serviceId === serviceId);
    if (!planItem) return null;

    // Check monthly usage
    const currentMonth = brDayjs().startOf('month').toDate();
    const usedThisMonth = await this.prisma.subscriptionUsage.count({
      where: {
        clientSubscriptionId: sub.id,
        serviceId,
        usedAt: { gte: currentMonth },
      },
    });

    const remaining = sub.plan.isUnlimited
      ? null
      : (planItem.sessionsPerMonth || 0) - usedThisMonth;

    if (!sub.plan.isUnlimited && remaining !== null && remaining <= 0) {
      return null; // No remaining sessions
    }

    return {
      subscriptionId: sub.id,
      planName: sub.plan.name,
      isUnlimited: sub.plan.isUnlimited,
      remaining,
      usedThisMonth,
    };
  }

  // ── Consumir sessão de assinatura (chamado no appointment.create) ──

  async consumeSession(
    subscriptionId: string,
    appointmentId: string,
    serviceId: string,
  ) {
    return this.prisma.subscriptionUsage.create({
      data: {
        clientSubscriptionId: subscriptionId,
        appointmentId,
        serviceId,
      },
    });
  }
}
