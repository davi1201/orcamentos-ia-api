// src/mastra/mastra-orchestrator.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Agent } from '@mastra/core/agent';
import { google } from '@ai-sdk/google';
import { AiToolExecutorService } from '../ai-agent/ai-tool-executor.service';
import { AiPromptBuilderService } from '../ai-agent/ai-prompt-builder.service';
import { PipelineManagerService } from '../ai-agent/pipeline-manager.service';
import { BusinessProfileResolver } from '../ai-agent/profiles/business-profile.resolver';
import {
  MachineContext,
  MachineResponse,
  LlmUsageAccumulator,
  IntentType,
} from '../ai-agent/machines/machine.interface';
import { createBridge, getToolsForIntent } from './tools';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MastraOrchestratorService {
  private readonly logger = new Logger(MastraOrchestratorService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly toolExecutor: AiToolExecutorService,
    private readonly promptBuilder: AiPromptBuilderService,
    private readonly pipelineManager: PipelineManagerService,
    private readonly profileResolver: BusinessProfileResolver,
    private readonly prisma: PrismaService,
  ) {}

  async process(
    context: MachineContext,
    intent: IntentType,
  ): Promise<MachineResponse> {
    const {
      tenantId,
      clientPhone,
      clientData,
      tenantConfig,
      history,
      state,
      hasUpcoming,
    } = context;

    // ── Build system prompt (reuses existing prompt builder) ──
    const systemPrompt = await this.buildPromptForIntent(
      intent,
      tenantId,
      clientPhone,
      clientData,
      tenantConfig,
      state,
      hasUpcoming,
      context,
    );

    // ── Build bridge + tools ──
    const bridge = createBridge(this.toolExecutor, tenantId, clientPhone);
    const tools = getToolsForIntent(intent, bridge);

    const toolCallsMade: string[] = [];
    const wrappedTools: Record<string, any> = {};
    for (const [name, tool] of Object.entries(tools)) {
      wrappedTools[name] = {
        ...tool,
        execute: async (input: any, execContext?: any) => {
          toolCallsMade.push(name);
          return (tool as any).execute(input, execContext);
        },
      };
    }

    // ── Build messages (user/assistant only — no system, no tool rounds) ──
    const messages = history
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content || '',
      }));

    // ── Create per-request agent ──
    const modelId =
      this.config.get<string>('MASTRA_LOCAL_MODEL') || 'gemini-2.5-flash';
    const maxSteps = this.config.get<number>('MASTRA_MAX_STEPS') || 5;

    const agent = new Agent({
      id: `orchestrator-${tenantId}`,
      name: 'OrcamentoBot',
      instructions: systemPrompt,
      model: google(modelId),
      tools: wrappedTools,
    });

    // ── Generate ──
    const startedAt = Date.now();
    try {
      const result = await agent.generate(messages, {
        maxSteps,
      });

      const elapsed = Date.now() - startedAt;
      this.logger.log(
        `[Mastra] ${intent} | tools: [${toolCallsMade.join(', ')}] | steps: ${result.steps?.length ?? 0} | ${elapsed}ms`,
      );

      const usage: LlmUsageAccumulator = {
        promptTokens: result.totalUsage?.inputTokens ?? 0,
        completionTokens: result.totalUsage?.outputTokens ?? 0,
        cacheWriteTokens: 0,
        cacheReadTokens: (result.totalUsage as any)?.cachedInputTokens ?? 0,
        totalTokens: result.totalUsage?.totalTokens ?? 0,
        llmCalls: result.steps?.length ?? 1,
      };

      return {
        finalResponse:
          result.text ||
          'Desculpe, não consegui processar sua solicitação. Pode tentar novamente?',
        updatedState: state,
        toolCallsMade,
        usage,
      };
    } catch (err: any) {
      this.logger.error(`[Mastra] Agent failed: ${err.message}`, err.stack);
      throw err;
    }
  }

  // ── Prompt builder dispatch by intent ──────────────────────────────────

  private async buildPromptForIntent(
    intent: IntentType,
    tenantId: string,
    clientPhone: string,
    clientData: any,
    tenantConfig: any,
    state: any,
    hasUpcoming: boolean,
    context: MachineContext,
  ): Promise<string> {
    switch (intent) {
      case IntentType.NEW_SALES: {
        const availProfs = await this.getActiveProfessionals(
          tenantId,
          state?.selectedServiceIds,
        );
        const profCount = availProfs.length || 1;
        return this.promptBuilder.buildSystemPrompt(
          tenantId,
          clientPhone,
          state,
          clientData,
          state?.pipelineState || 'GATHERING',
          profCount,
          availProfs,
        );
      }

      case IntentType.MANAGE_APPOINTMENT: {
        const upcoming = await this.prisma.appointment.findMany({
          where: {
            tenantId,
            client: { phone: clientPhone },
            status: { in: ['SCHEDULED', 'CONFIRMED'] },
            startAt: { gte: new Date() },
          },
          include: {
            professional: { select: { name: true } },
            services: {
              include: { service: { select: { name: true } } },
            },
          },
          orderBy: { startAt: 'asc' },
          take: 10,
        });
        return this.promptBuilder.buildManagementPrompt(
          tenantId,
          clientPhone,
          clientData,
          upcoming,
          state,
        );
      }

      case IntentType.FAQ_SUPPORT: {
        const nextAppt = hasUpcoming
          ? await this.prisma.appointment.findFirst({
              where: {
                tenantId,
                client: { phone: clientPhone },
                status: { in: ['SCHEDULED', 'CONFIRMED'] },
                startAt: { gte: new Date() },
              },
              include: {
                professional: { select: { name: true } },
                services: {
                  include: { service: { select: { name: true } } },
                },
              },
              orderBy: { startAt: 'asc' },
            })
          : null;
        return this.promptBuilder.buildFaqPrompt(
          tenantId,
          clientPhone,
          clientData,
          hasUpcoming,
          nextAppt,
          state,
        );
      }

      case IntentType.ADMIN_COMMAND: {
        const profId = context.professionalId;
        if (!profId) return 'Você é um assistente administrativo.';
        const prof = await this.prisma.professional.findUnique({
          where: { id: profId },
          select: { name: true },
        });
        return this.promptBuilder.buildAdminPrompt(
          tenantId,
          profId,
          prof?.name || 'Profissional',
          tenantConfig,
          state,
        );
      }

      default:
        return this.promptBuilder.buildFaqPrompt(
          tenantId,
          clientPhone,
          clientData,
          hasUpcoming,
          null,
          state,
        );
    }
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  private async getActiveProfessionals(
    tenantId: string,
    serviceIds?: string[],
  ): Promise<
    {
      id: string;
      name: string;
      sex?: string | null;
      description?: string | null;
    }[]
  > {
    if (!serviceIds || serviceIds.length === 0) return [];

    const globalOpenHours = await this.prisma.businessHour.findMany({
      where: { tenantId, professionalId: null, isOpen: true },
      select: { id: true },
      take: 1,
    });
    const hasGlobalOpen = globalOpenHours.length > 0;

    const professionals = await this.prisma.professional.findMany({
      where: {
        tenantId,
        isActive: true,
        deletedAt: null,
        services: {
          some: {
            service: {
              tenantId,
              isActive: true,
              deletedAt: null,
              id: { in: serviceIds },
            },
          },
        },
      },
      select: {
        id: true,
        name: true,
        sex: true,
        description: true,
        businessHours: { select: { isOpen: true } },
      },
    });

    return professionals
      .filter((p) => {
        const specific = p.businessHours || [];
        return specific.length > 0
          ? specific.some((bh) => bh.isOpen)
          : hasGlobalOpen;
      })
      .map((p) => ({
        id: p.id,
        name: p.name,
        sex: p.sex,
        description: p.description,
      }));
  }
}
