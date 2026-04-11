// src/ai-agent/machines/management.machine.ts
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
export class ManagementMachineService implements IAgentMachine {
  private readonly logger = new Logger(ManagementMachineService.name);
  readonly intent = IntentType.MANAGE_APPOINTMENT;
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
      clientData,
      history,
      state,
      isSimulation,
    } = context;
    let currentState = state || {};

    // ── BUSCA DE DADOS PROATIVA ──
    const upcomingAppointments = await this.prisma.appointment.findMany({
      where: {
        tenantId,
        client: { phone: clientPhone },
        status: { in: ['SCHEDULED', 'CONFIRMED'] },
        startAt: { gte: new Date() },
      },
      include: {
        services: { include: { service: true } },
        professional: true,
      },
      orderBy: { startAt: 'asc' },
    });

    const systemPrompt = await this.promptBuilder.buildManagementPrompt(
      tenantId,
      clientPhone,
      clientData,
      upcomingAppointments,
      currentState,
    );

    const contextHistory = buildContextWindow(history);

    const aiMessages: LlmMessage[] = [
      { role: 'system', content: systemPrompt },
      ...contextHistory,
    ];
    const availableTools = this.getToolsForManagement(tenantId);

    let finalResponse = '';
    let aiRounds = 0;
    let roundStartIdx = aiMessages.length;
    const toolCallsMade: string[] = [];
    const toolCallCache = new Map<string, string>();
    let toolFailures = 0;
    let hallucinationRetried = false;
    const usageAcc: LlmUsageAccumulator = {
      promptTokens: 0,
      completionTokens: 0,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      totalTokens: 0,
      llmCalls: 0,
    };

    while (aiRounds < 5) {
      if (finalResponse) break;
      aiRounds++;

      // Comprimir tool results de rounds anteriores para economia de tokens
      if (aiRounds > 1) {
        compressOldToolResults(aiMessages, roundStartIdx);
      }
      roundStartIdx = aiMessages.length;

      writeDebugPrompt(
        'MANAGEMENT',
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
        const text = response.content ?? '';

        // ── GUARD ANTI-ALUCINAÇÃO: reagendar/cancelar sem tool call real ──
        const claimsUpdate =
          /atualizado|reagendado|alterado|mudança\s+(confirmada|feita|realizada)|horário\s+(alterado|atualizado|mudado)|remarcado/i.test(
            text,
          );
        const claimsCancel =
          /cancelado\s+com\s+sucesso|agendamento\s+(foi\s+)?cancelado/i.test(
            text,
          );
        const didUpdate = toolCallsMade.includes('update_appointment');
        const didCancel = toolCallsMade.includes('cancel_appointment');

        if (claimsUpdate && !didUpdate && !hallucinationRetried) {
          hallucinationRetried = true;
          this.logger.warn(
            '[ManagementMachine] HALLUCINATION GUARD: AI claimed update but never called update_appointment. Forcing retry.',
          );
          aiMessages.push(
            { role: 'assistant', content: text },
            {
              role: 'system',
              content:
                '[ERRO CRÍTICO] Você disse que o agendamento foi atualizado, mas NÃO chamou a ferramenta update_appointment. ' +
                'O agendamento NÃO foi alterado no sistema. Você DEVE chamar update_appointment(appointmentId, newDatetime) ' +
                'com o datetime ISO exato do slot escolhido para efetivar a alteração. Faça isso AGORA.',
            },
          );
          continue; // volta ao loop para o LLM corrigir
        }

        if (claimsCancel && !didCancel && !hallucinationRetried) {
          hallucinationRetried = true;
          this.logger.warn(
            '[ManagementMachine] HALLUCINATION GUARD: AI claimed cancel but never called cancel_appointment. Forcing retry.',
          );
          aiMessages.push(
            { role: 'assistant', content: text },
            {
              role: 'system',
              content:
                '[ERRO CRÍTICO] Você disse que o agendamento foi cancelado, mas NÃO chamou a ferramenta cancel_appointment. ' +
                'O agendamento NÃO foi cancelado. Chame cancel_appointment(appointmentId) AGORA para efetivar.',
            },
          );
          continue;
        }

        finalResponse = text;
        break;
      }

      aiMessages.push({
        role: 'assistant',
        content: response.content ?? '',
        tool_calls: response.toolCalls || undefined,
      });

      let dataChangedThisRound = false;

      for (const toolCall of response.toolCalls || []) {
        const toolName = toolCall.function.name;
        toolCallsMade.push(toolName);
        const args = JSON.parse(toolCall.function.arguments);

        // Dedup: se a mesma ferramenta+args já foi chamada, retorna cache
        const cacheKey = `${toolName}:${toolCall.function.arguments}`;
        const cachedResult = toolCallCache.get(cacheKey);
        if (cachedResult) {
          this.logger.warn(
            `[ManagementMachine] Skipping duplicate tool call: ${toolName}`,
          );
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
          toolName,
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

        // Track data-changing tools for prompt re-evaluation
        if (
          [
            'cancel_appointment',
            'confirm_appointment',
            'update_appointment',
            'update_appointment_services',
          ].includes(toolName)
        ) {
          try {
            const parsed = JSON.parse(result);
            if (!parsed.error) dataChangedThisRound = true;
          } catch {
            // ignore
          }
        }

        aiMessages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: result,
        });
      }

      // ── RE-EVALUATE PROMPT after data-changing tools ──
      if (dataChangedThisRound) {
        const refreshedAppointments = await this.prisma.appointment.findMany({
          where: {
            tenantId,
            client: { phone: clientPhone },
            status: { in: ['SCHEDULED', 'CONFIRMED'] },
            startAt: { gte: new Date() },
          },
          include: {
            services: { include: { service: true } },
            professional: true,
          },
          orderBy: { startAt: 'asc' },
        });

        const newSystemPrompt = await this.promptBuilder.buildManagementPrompt(
          tenantId,
          clientPhone,
          clientData,
          refreshedAppointments,
          currentState,
        );

        aiMessages[0] = { role: 'system', content: newSystemPrompt };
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
        '[ManagementMachine] Loop exhausted without text response. Forcing final LLM call.',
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

  private getToolsForManagement(tenantId: string): any[] {
    const all = [...this.toolExecutor.getToolDefinitions(tenantId)];
    return all.filter((t) =>
      [
        'get_client_appointments',
        'cancel_appointment',
        'confirm_appointment',
        'update_appointment',
        'update_appointment_services',
        'get_available_slots',
        'list_services',
        'list_professionals',
        'register_complaint',
        'close_conversation',
        'request_human',
      ].includes(t.function.name),
    );
  }
}
