// src/ai-agent/machines/admin.machine.ts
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
  compressOldToolResults,
} from '../utils/context-window.util';

@Injectable()
export class AdminMachineService implements IAgentMachine {
  private readonly logger = new Logger(AdminMachineService.name);
  readonly intent = IntentType.ADMIN_COMMAND;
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
      professionalId,
    } = context;
    let currentState = state || {};

    if (!professionalId) {
      return {
        finalResponse:
          'Não foi possível identificar seu cadastro de profissional. Verifique com o administrador.',
        updatedState: currentState,
        toolCallsMade: [],
      };
    }

    const professional = await this.prisma.professional.findUnique({
      where: { id: professionalId },
      select: { name: true },
    });

    const systemPrompt = await this.promptBuilder.buildAdminPrompt(
      tenantId,
      professionalId,
      professional?.name || 'Profissional',
      tenantConfig,
      currentState,
    );

    const contextHistory = buildContextWindow(history);

    const aiMessages: LlmMessage[] = [
      { role: 'system', content: systemPrompt },
      ...contextHistory,
    ];

    const availableTools = this.toolExecutor.getAdminToolDefinitions();

    let finalResponse = '';
    let aiRounds = 0;
    let roundStartIdx = aiMessages.length;
    const toolCallsMade: string[] = [];
    const toolCallCache = new Map<string, string>();
    const usageAcc: LlmUsageAccumulator = {
      promptTokens: 0,
      completionTokens: 0,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      totalTokens: 0,
      llmCalls: 0,
    };

    while (aiRounds < 4) {
      if (finalResponse) break;
      aiRounds++;

      if (aiRounds > 1) {
        compressOldToolResults(aiMessages, roundStartIdx);
      }
      roundStartIdx = aiMessages.length;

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
        const toolName = toolCall.function.name;
        toolCallsMade.push(toolName);
        const args = JSON.parse(toolCall.function.arguments);

        const cacheKey = `${toolName}:${toolCall.function.arguments}`;
        const cachedResult = toolCallCache.get(cacheKey);
        if (cachedResult) {
          aiMessages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: cachedResult,
          });
          continue;
        }

        // Inject professionalId into all admin tool calls
        const result = await this.toolExecutor.execute(
          tenantId,
          clientPhone,
          toolName,
          { ...args, professionalId },
        );

        toolCallCache.set(cacheKey, result);

        aiMessages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: result,
        });
      }
    }

    if (!finalResponse) {
      finalResponse =
        'Desculpe, não consegui processar sua solicitação. Pode repetir?';
    }

    currentState.greeted = true;

    return {
      finalResponse,
      updatedState: currentState,
      toolCallsMade,
      usage: usageAcc,
    };
  }
}
