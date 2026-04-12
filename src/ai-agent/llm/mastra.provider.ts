import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError } from 'axios';
import {
  LlmCallOptions,
  LlmMessage,
  LlmProvider,
  LlmResponse,
  LlmTool,
  LlmToolCall,
} from './llm-provider.interface';
import {
  buildMastraResourceId,
  buildMastraThreadId,
  normalizeMastraPhone,
} from '../../mastra/mastra-memory-scope.util';

@Injectable()
export class MastraProvider implements LlmProvider {
  private readonly logger = new Logger(MastraProvider.name);
  private readonly baseUrl: string;
  private readonly fallbackBaseUrl =
    'https://gateway-api.mastra.ai/v1/chat/completions';
  private readonly apiKey?: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(private readonly configService: ConfigService) {
    this.baseUrl =
      this.configService.get<string>('MASTRA_GATEWAY_URL') ||
      this.fallbackBaseUrl;
    this.apiKey = this.configService.get<string>('MASTRA_API_KEY') || undefined;
    this.model =
      this.configService.get<string>('MASTRA_MODEL') || 'gemini-2.5-flash';
    this.timeoutMs = Number(
      this.configService.get('MASTRA_TIMEOUT_MS') || 10000,
    );
    this.maxRetries = Number(this.configService.get('MASTRA_MAX_RETRIES') || 2);
  }

  isConfigured(): boolean {
    return !!this.apiKey;
  }

  getModelName(): string {
    return this.model;
  }

  async call(options: LlmCallOptions): Promise<LlmResponse> {
    if (!this.isConfigured()) {
      throw new Error('[MastraProvider] MASTRA_API_KEY is not configured');
    }

    const payload: Record<string, unknown> = {
      model: this.model,
      messages: this.convertMessages(options.messages),
      temperature: options.temperature ?? 0,
    };

    if (typeof options.maxTokens === 'number') {
      payload.max_tokens = options.maxTokens;
    }

    if (options.tools.length > 0) {
      payload.tools = this.convertTools(options.tools);
      payload.tool_choice = 'auto';
    }

    let attempt = 0;
    let lastError: unknown;
    let currentUrl = this.baseUrl;

    while (attempt <= this.maxRetries) {
      try {
        const response = await axios.post(currentUrl, payload, {
          timeout: this.timeoutMs,
          headers: this.buildHeaders(options),
        });

        return this.normalizeResponse(response.data);
      } catch (error: unknown) {
        lastError = error;

        if (this.shouldFallbackToCloud(currentUrl, error)) {
          this.logger.warn(
            `[MastraProvider] Gateway local indisponível em ${currentUrl}. Usando gateway cloud ${this.fallbackBaseUrl}.`,
          );
          currentUrl = this.fallbackBaseUrl;
          continue;
        }

        const shouldRetry = this.shouldRetry(error);
        if (!shouldRetry || attempt === this.maxRetries) {
          throw error;
        }

        const backoffMs = 250 * Math.pow(2, attempt);
        this.logger.warn(
          `[MastraProvider] call failed (attempt ${attempt + 1}), retry in ${backoffMs}ms`,
        );
        await this.delay(backoffMs);
      }

      attempt += 1;
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('[MastraProvider] unknown provider error');
  }

  private buildHeaders(options: LlmCallOptions): Record<string, string> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      'Content-Type': 'application/json',
    };

    const resourceId =
      options.metadata?.resourceId || this.buildDefaultResourceId(options);
    const threadId =
      options.metadata?.threadId || this.buildDefaultThreadId(options);

    if (resourceId) {
      headers['x-resource-id'] = resourceId;
    }

    if (threadId) {
      headers['x-thread-id'] = threadId;
    }

    return headers;
  }

  private buildDefaultResourceId(options: LlmCallOptions): string | undefined {
    const tenantId = options.metadata?.tenantId;
    if (!tenantId) {
      return undefined;
    }

    const clientPhone = normalizeMastraPhone(
      options.metadata?.clientPhone || '',
    );
    if (clientPhone) {
      return buildMastraResourceId(tenantId, clientPhone);
    }

    return `tenant-${tenantId}`;
  }

  private buildDefaultThreadId(options: LlmCallOptions): string | undefined {
    const tenantId = options.metadata?.tenantId;
    const clientPhone = normalizeMastraPhone(
      options.metadata?.clientPhone || '',
    );

    if (tenantId && clientPhone) {
      return buildMastraThreadId(tenantId, clientPhone);
    }

    if (options.metadata?.conversationId) {
      return `conversation:${options.metadata.conversationId}`;
    }

    return undefined;
  }

  private normalizeResponse(payload: any): LlmResponse {
    const choice = payload?.choices?.[0] || {};
    const message = choice?.message || {};

    const toolCalls = this.extractToolCalls(message.tool_calls);
    const finishReason = this.mapFinishReason(choice?.finish_reason, toolCalls);

    const usage = payload?.usage
      ? {
          promptTokens: payload.usage.prompt_tokens,
          completionTokens: payload.usage.completion_tokens,
          totalTokens: payload.usage.total_tokens,
          cacheWriteTokens: payload.usage.cache_creation_input_tokens,
          cacheReadTokens: payload.usage.cache_read_input_tokens,
        }
      : undefined;

    return {
      finishReason,
      content: this.extractTextContent(message.content),
      toolCalls,
      provider: 'mastra',
      model: this.model,
      usage,
    };
  }

  private mapFinishReason(
    finishReason: string | undefined,
    toolCalls: LlmToolCall[] | null,
  ): LlmResponse['finishReason'] {
    if (finishReason === 'tool_calls' || (toolCalls && toolCalls.length > 0)) {
      return 'tool_calls';
    }

    if (finishReason === 'stop') {
      return 'stop';
    }

    if (finishReason === 'length') {
      return 'length';
    }

    return 'other';
  }

  private extractTextContent(content: unknown): string | null {
    if (typeof content === 'string') {
      const text = content.trim();
      return text || null;
    }

    if (Array.isArray(content)) {
      const text = content
        .map((chunk: any) => {
          if (typeof chunk === 'string') {
            return chunk;
          }

          if (chunk?.type === 'text' && typeof chunk?.text === 'string') {
            return chunk.text;
          }

          return '';
        })
        .join(' ')
        .trim();

      return text || null;
    }

    return null;
  }

  private extractToolCalls(rawToolCalls: unknown): LlmToolCall[] | null {
    if (!Array.isArray(rawToolCalls) || rawToolCalls.length === 0) {
      return null;
    }

    const parsed = rawToolCalls
      .map((toolCall: any) => {
        const functionName = toolCall?.function?.name;
        if (!functionName) {
          return null;
        }

        const args = toolCall?.function?.arguments;
        const argsText =
          typeof args === 'string' ? args : JSON.stringify(args || {});

        return {
          id: toolCall.id || `tool_${Math.random().toString(36).slice(2, 10)}`,
          type: 'function' as const,
          function: {
            name: functionName,
            arguments: argsText,
          },
        };
      })
      .filter((item): item is LlmToolCall => !!item);

    return parsed.length > 0 ? parsed : null;
  }

  private convertMessages(
    messages: LlmMessage[],
  ): Array<Record<string, unknown>> {
    return messages.map((message) => {
      if (message.role === 'assistant') {
        return {
          role: message.role,
          content: message.content ?? '',
          ...(message.tool_calls
            ? {
                tool_calls: message.tool_calls.map((toolCall) => ({
                  id: toolCall.id,
                  type: 'function',
                  function: {
                    name: toolCall.function.name,
                    arguments: toolCall.function.arguments,
                  },
                })),
              }
            : {}),
        };
      }

      if (message.role === 'tool') {
        return {
          role: 'tool',
          content: message.content ?? '',
          tool_call_id: message.tool_call_id,
        };
      }

      return {
        role: message.role,
        content: message.content ?? '',
      };
    });
  }

  private convertTools(tools: LlmTool[]): Array<Record<string, unknown>> {
    return tools.map((tool) => ({
      type: 'function',
      function: {
        name: tool.function.name,
        description: tool.function.description,
        parameters: tool.function.parameters,
      },
    }));
  }

  private shouldRetry(error: unknown): boolean {
    if (!axios.isAxiosError(error)) {
      return false;
    }

    const axiosError = error as AxiosError;
    if (!axiosError.response) {
      return true;
    }

    const status = axiosError.response.status;
    return status === 429 || status >= 500;
  }

  private shouldFallbackToCloud(url: string, error: unknown): boolean {
    return (
      url !== this.fallbackBaseUrl &&
      this.isLocalGatewayUrl(url) &&
      this.isConnectionFailure(error)
    );
  }

  private isLocalGatewayUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      const isLocalHost =
        host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
      return isLocalHost || parsed.port === '4111';
    } catch {
      return false;
    }
  }

  private isConnectionFailure(error: unknown): boolean {
    if (!axios.isAxiosError(error)) {
      return false;
    }

    const axiosError = error as AxiosError;
    if (axiosError.response) {
      return false;
    }

    const code = (axiosError as any)?.code;
    return [
      'ECONNREFUSED',
      'ENOTFOUND',
      'ECONNRESET',
      'EAI_AGAIN',
      'ETIMEDOUT',
    ].includes(code);
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
