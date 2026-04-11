// src/ai-agent/machines/faq.machine.ts
import { Injectable, Logger } from '@nestjs/common';
import {
  IAgentMachine,
  IntentType,
  LlmUsageAccumulator,
  MachineContext,
  MachineResponse,
} from './machine.interface';
import { LlmProvider, LlmMessage } from '../llm/index';
import { LlmGatewayService } from '../llm/llm-gateway.service';
import { AiToolExecutorService } from '../ai-tool-executor.service';
import { AiPromptBuilderService } from '../ai-prompt-builder.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  buildContextWindow,
  writeDebugPrompt,
  compressOldToolResults,
} from '../utils/context-window.util';

@Injectable()
export class FaqMachineService implements IAgentMachine {
  private readonly logger = new Logger(FaqMachineService.name);
  readonly intent = IntentType.FAQ_SUPPORT;
  private llm: LlmProvider;

  constructor(
    private llmGateway: LlmGatewayService,
    private toolExecutor: AiToolExecutorService,
    private prisma: PrismaService,
    private promptBuilder: AiPromptBuilderService,
  ) {
    this.llm = llmGateway;
  }

  async process(context: MachineContext): Promise<MachineResponse> {
    const {
      tenantId,
      clientPhone,
      tenantConfig,
      history,
      state,
      hasUpcoming,
      clientData,
      isSimulation,
    } = context;
    let currentState = state || {};

    // ── BUSCA DE AGENDAMENTOS (Para saudações contextuais) ──
    let nextAppointment = null;
    if (hasUpcoming) {
      const upcoming = await this.prisma.appointment.findMany({
        where: {
          tenantId,
          client: { phone: clientPhone },
          status: { in: ['SCHEDULED', 'CONFIRMED'] },
          startAt: { gte: new Date() },
        },
        include: { services: { include: { service: true } } },
        orderBy: { startAt: 'asc' },
        take: 1,
      });

      if (upcoming.length > 0) {
        nextAppointment = upcoming[0];
      }
    }

    const systemPrompt = await this.promptBuilder.buildFaqPrompt(
      tenantId,
      clientPhone,
      clientData,
      hasUpcoming,
      nextAppointment,
      currentState,
    );

    const contextHistory = buildContextWindow(history);

    const aiMessages: LlmMessage[] = [
      { role: 'system', content: systemPrompt },
      ...contextHistory,
    ];
    const availableTools = this.getToolsForFaq(tenantId);

    let finalResponse = '';
    let aiRounds = 0;
    let roundStartIdx = aiMessages.length;
    const toolCallsMade: string[] = [];
    const toolCallCache = new Map<string, string>();
    let toolFailures = 0;
    const usageAcc: LlmUsageAccumulator = {
      promptTokens: 0,
      completionTokens: 0,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      totalTokens: 0,
      llmCalls: 0,
    };

    while (aiRounds < 3) {
      if (finalResponse) break;
      aiRounds++;

      // Comprimir tool results de rounds anteriores para economia de tokens
      if (aiRounds > 1) {
        compressOldToolResults(aiMessages, roundStartIdx);
      }
      roundStartIdx = aiMessages.length;

      writeDebugPrompt(
        'FAQ_SUPPORT',
        aiRounds,
        aiMessages,
        availableTools,
        tenantId,
        clientPhone,
      );

      const response = await this.llm.call({
        messages: aiMessages,
        tools: availableTools,
        temperature: 0.2,
        metadata: {
          tenantId,
          clientPhone,
          intent: this.intent,
        },
      });

      if (response.usage) {
        usageAcc.promptTokens += response.usage.promptTokens ?? 0;
        usageAcc.completionTokens += response.usage.completionTokens ?? 0;
        usageAcc.cacheWriteTokens += response.usage.cacheWriteTokens ?? 0;
        usageAcc.cacheReadTokens += response.usage.cacheReadTokens ?? 0;
        usageAcc.totalTokens += response.usage.totalTokens ?? 0;
        usageAcc.llmCalls++;
      }

      if (response.finishReason !== 'tool_calls') {
        finalResponse = response.content ?? '';
        break;
      }

      aiMessages.push({
        role: 'assistant',
        content: response.content ?? '',
        tool_calls: response.toolCalls || undefined,
      });

      for (const toolCall of response.toolCalls || []) {
        toolCallsMade.push(toolCall.function.name);
        const args = JSON.parse(toolCall.function.arguments);

        const cacheKey = `${toolCall.function.name}:${toolCall.function.arguments}`;
        const cachedResult = toolCallCache.get(cacheKey);
        if (cachedResult) {
          aiMessages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: cachedResult,
          });
          continue;
        }

        const result = await this.toolExecutor.execute(
          tenantId,
          clientPhone,
          toolCall.function.name,
          {
            ...args,
            phone: clientPhone,
            state: currentState,
            isSimulation: !!isSimulation,
          },
        );

        toolCallCache.set(cacheKey, result);

        // Track failures for escalation
        try {
          const parsed = JSON.parse(result);
          if (parsed.error) toolFailures++;
        } catch {
          // non-JSON result — not a failure
        }

        aiMessages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: result,
        });
      }

      // ── FALLBACK ESCALATION: 3+ failures → suggest human ──
      if (toolFailures >= 3) {
        aiMessages.push({
          role: 'system',
          content:
            '[ATENÇÃO] Múltiplas operações falharam. Sugira ao cliente que entre em contato ' +
            'diretamente com o estabelecimento ou use request_human para transferir.',
        });
      }

      // ── GREETING REMINDER ──
      if (!currentState.greeted && toolCallsMade.length > 0) {
        aiMessages.push({
          role: 'system',
          content:
            '[LEMBRETE CRÍTICO] O cliente AINDA NÃO foi saudado nesta conversa. ' +
            'Sua resposta DEVE começar com a saudação (ex: "Bom dia! 😊 Eu sou a [nome]...") ' +
            'ANTES de apresentar qualquer informação. COMBINE saudação + conteúdo útil em UMA SÓ resposta.',
        });
      }
    }

    if (finalResponse) {
      currentState.greeted = true;
    }

    // Fallback: se o loop esgotou sem gerar resposta textual, forçar uma resposta
    if (!finalResponse?.trim()) {
      this.logger.warn(
        '[FaqMachine] Loop exhausted without text response. Forcing final LLM call.',
      );
      const finalTry = await this.llm.call({
        messages: [
          ...aiMessages,
          {
            role: 'system',
            content:
              '[LIMITE] Todas as ferramentas já foram chamadas. Agora RESPONDA ao cliente com base nos dados obtidos. NÃO chame mais ferramentas.',
          },
        ],
        tools: [],
        temperature: 0,
        metadata: {
          tenantId,
          clientPhone,
          intent: this.intent,
        },
      });
      if (finalTry.usage) {
        usageAcc.promptTokens += finalTry.usage.promptTokens ?? 0;
        usageAcc.completionTokens += finalTry.usage.completionTokens ?? 0;
        usageAcc.cacheWriteTokens += finalTry.usage.cacheWriteTokens ?? 0;
        usageAcc.cacheReadTokens += finalTry.usage.cacheReadTokens ?? 0;
        usageAcc.totalTokens += finalTry.usage.totalTokens ?? 0;
        usageAcc.llmCalls++;
      }
      finalResponse = finalTry.content ?? '';
    }

    return {
      finalResponse,
      updatedState: currentState,
      toolCallsMade,
      usage: usageAcc,
    };
  }

  private getToolsForFaq(tenantId: string): any[] {
    const all = [...this.toolExecutor.getToolDefinitions(tenantId)];
    return all.filter((t) =>
      [
        'get_business_hours',
        'get_tenant_faq_info',
        'list_services',
        'list_professionals',
        'get_client_appointments',
        'register_complaint',
        'close_conversation',
        'request_human',
      ].includes(t.function.name),
    );
  }
}
