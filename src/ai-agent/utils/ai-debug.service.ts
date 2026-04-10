// src/ai-agent/utils/ai-debug.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../redis/redis.service';

const DEBUG_TTL = 3600; // 1 hour
const MAX_ENTRIES_PER_SESSION = 50;

/**
 * Serviço de debug que armazena cada prompt/resposta da IA no Redis
 * para facilitar a análise de problemas.
 *
 * Estrutura no Redis:
 *   debug:ai:{tenantId}:{phone}:latest    → JSON com o último round completo
 *   debug:ai:{tenantId}:{phone}:rounds    → List com todos os rounds da sessão
 *   debug:ai:{tenantId}:{phone}:summary   → Resumo rápido da conversa
 */
@Injectable()
export class AiDebugService {
  private readonly logger = new Logger(AiDebugService.name);

  constructor(private readonly redis: RedisService) {}

  private baseKey(tenantId: string, phone: string): string {
    return `debug:ai:${tenantId}:${phone}`;
  }

  /**
   * Registra um round completo de chamada LLM.
   */
  async logRound(params: {
    tenantId: string;
    phone: string;
    machine: string;
    stage: string;
    round: number;
    systemPrompt: string;
    messages: any[];
    tools: string[];
    response?: {
      content?: string;
      toolCalls?: any[];
      finishReason?: string;
    };
    toolResults?: { toolName: string; args: any; result: string }[];
  }): Promise<void> {
    try {
      const base = this.baseKey(params.tenantId, params.phone);
      const entry = {
        timestamp: new Date().toISOString(),
        machine: params.machine,
        stage: params.stage,
        round: params.round,
        systemPromptLength: params.systemPrompt.length,
        systemPromptPreview: params.systemPrompt.substring(0, 6000),
        messageCount: params.messages.length,
        tools: params.tools,
        response: params.response
          ? {
              finishReason: params.response.finishReason,
              contentPreview: params.response.content?.substring(0, 500) || '',
              toolCalls: params.response.toolCalls?.map((tc) => ({
                name: tc.function?.name,
                args: tc.function?.arguments,
              })),
            }
          : undefined,
        toolResults: params.toolResults,
      };

      const entryStr = JSON.stringify(entry);

      // Store latest round
      await this.redis.set(`${base}:latest`, entryStr, DEBUG_TTL);

      // Append to rounds list (trim to max)
      const roundsKey = `${base}:rounds`;
      await this.redis.rpush(roundsKey, entryStr);
      await this.redis.ltrim(roundsKey, -MAX_ENTRIES_PER_SESSION, -1);
      await this.redis.expire(roundsKey, DEBUG_TTL);

      // Update summary
      const summary = {
        lastUpdated: new Date().toISOString(),
        machine: params.machine,
        currentStage: params.stage,
        totalRounds: params.round,
        lastToolCalls: params.response?.toolCalls?.map(
          (tc) => tc.function?.name,
        ),
        lastResponse: params.response?.content?.substring(0, 200),
      };
      await this.redis.set(
        `${base}:summary`,
        JSON.stringify(summary),
        DEBUG_TTL,
      );
    } catch (error) {
      this.logger.warn(`Debug log failed: ${error.message}`);
    }
  }

  /**
   * Registra a execução de uma ferramenta individual.
   */
  async logToolExecution(params: {
    tenantId: string;
    phone: string;
    toolName: string;
    args: any;
    result: string;
    durationMs: number;
  }): Promise<void> {
    try {
      const base = this.baseKey(params.tenantId, params.phone);
      const entry = {
        timestamp: new Date().toISOString(),
        tool: params.toolName,
        args: params.args,
        resultPreview: params.result.substring(0, 500),
        durationMs: params.durationMs,
        success: !params.result.includes('"error"'),
      };

      const key = `${base}:tools`;
      await this.redis.rpush(key, JSON.stringify(entry));
      await this.redis.ltrim(key, -MAX_ENTRIES_PER_SESSION, -1);
      await this.redis.expire(key, DEBUG_TTL);
    } catch (error) {
      this.logger.warn(`Debug tool log failed: ${error.message}`);
    }
  }

  /**
   * Limpa os dados de debug de uma sessão.
   */
  async clearSession(tenantId: string, phone: string): Promise<void> {
    const base = this.baseKey(tenantId, phone);
    await this.redis.del(`${base}:latest`);
    await this.redis.del(`${base}:rounds`);
    await this.redis.del(`${base}:summary`);
    await this.redis.del(`${base}:tools`);
  }
}
