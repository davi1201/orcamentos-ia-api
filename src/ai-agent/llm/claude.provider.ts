import Anthropic from '@anthropic-ai/sdk';
import { Injectable, Logger } from '@nestjs/common';
import {
  LlmProvider,
  LlmCallOptions,
  LlmResponse,
  LlmMessage,
  LlmTool,
  LlmToolCall,
} from './llm-provider.interface';

/**
 * Claude (Anthropic) LLM Provider
 *
 * Diferenças-chave em relação a OpenAI/Gemini:
 * - System prompt é um parâmetro separado (`system`), não uma mensagem
 * - Tool results são blocos `tool_result` dentro de mensagens `user`
 * - Cada mensagem pode ter múltiplos blocos de conteúdo (text, tool_use, tool_result)
 * - Alternância estrita user/assistant (sem mensagens system intermediárias)
 * - Claude identifica tool_use com `stop_reason: 'tool_use'`
 */
@Injectable()
export class ClaudeProvider implements LlmProvider {
  private readonly logger = new Logger(ClaudeProvider.name);
  private client: Anthropic;
  private model: string;

  constructor() {
    this.client = new Anthropic({ apiKey: process.env.CLAUDE_API_KEY ?? '' });
    this.model = process.env.CLAUDE_MODEL ?? 'claude-haiku-4-5-20251001';
  }

  isConfigured(): boolean {
    return !!(process.env.CLAUDE_API_KEY ?? '').trim();
  }

  getModelName(): string {
    return this.model;
  }

  async call(options: LlmCallOptions): Promise<LlmResponse> {
    // Separar system prompt das mensagens de conversa
    const { systemPrompt, messages } = this.buildMessages(options.messages);

    // Converter tools para formato Anthropic
    const tools = this.convertTools(options.tools);

    // Dividir system prompt em parte estática (cache) e dinâmica (sem cache)
    const CACHE_MARKER = '<!-- CACHE_BREAK -->';
    const markerIdx = systemPrompt.indexOf(CACHE_MARKER);
    const systemBlocks: Anthropic.TextBlockParam[] =
      markerIdx !== -1
        ? [
            {
              type: 'text' as const,
              text: systemPrompt.slice(0, markerIdx).trim(),
              cache_control: { type: 'ephemeral' as const },
            },
            {
              type: 'text' as const,
              text: systemPrompt.slice(markerIdx + CACHE_MARKER.length).trim(),
            },
          ]
        : [
            {
              type: 'text' as const,
              text: systemPrompt,
              cache_control: { type: 'ephemeral' as const },
            },
          ];

    const params: Anthropic.MessageCreateParamsNonStreaming = {
      model: this.model,
      max_tokens: options.maxTokens ?? 1024,
      temperature: options.temperature ?? 0,
      system: systemBlocks,
      messages,
      ...(tools.length > 0 && { tools }),
    };

    const response = await this.client.messages.create(params);

    // Extrair texto e tool_use da resposta
    const toolCalls: LlmToolCall[] = [];
    let textContent = '';

    for (const block of response.content) {
      if (block.type === 'text') {
        textContent += block.text;
      } else if (block.type === 'tool_use') {
        toolCalls.push({
          id: block.id,
          type: 'function',
          function: {
            name: block.name,
            arguments: JSON.stringify(block.input ?? {}),
          },
        });
      }
    }

    const hasToolCalls = toolCalls.length > 0;

    return {
      finishReason: response.stop_reason === 'tool_use' ? 'tool_calls' : 'stop',
      content: textContent || null,
      toolCalls: hasToolCalls ? toolCalls : null,
      provider: 'claude',
      model: this.model,
      usage: {
        promptTokens: response.usage.input_tokens,
        completionTokens: response.usage.output_tokens,
        totalTokens: response.usage.input_tokens + response.usage.output_tokens,
        cacheWriteTokens:
          (response.usage as any).cache_creation_input_tokens ?? 0,
        cacheReadTokens: (response.usage as any).cache_read_input_tokens ?? 0,
      },
    };
  }

  /**
   * Converte mensagens do formato unificado (OpenAI-style) para o formato Claude.
   *
   * Claude tem regras diferentes:
   * 1. System prompt é um parâmetro separado; NÃO é uma mensagem
   * 2. System messages intermediárias (injetadas durante rounds) são incorporadas
   *    como blocos de texto prefixados dentro de mensagens user
   * 3. Tool results são blocos `tool_result` dentro de mensagens `user`
   * 4. Mensagens devem ALTERNAR entre user e assistant
   * 5. assistant messages com tool_calls viram blocos tool_use
   */
  private buildMessages(msgs: LlmMessage[]): {
    systemPrompt: string;
    messages: Anthropic.MessageParam[];
  } {
    let systemPrompt = '';
    const rawMessages: Anthropic.MessageParam[] = [];

    for (const msg of msgs) {
      if (msg.role === 'system') {
        if (!systemPrompt) {
          // Primeira system message → system prompt principal (adaptado para XML)
          // ClaudePromptBuilderService já gera XML nativo — sem adaptação necessária
          systemPrompt = msg.content ?? '';
        } else {
          // System messages intermediárias → injetar como user message
          rawMessages.push({
            role: 'user',
            content: [
              {
                type: 'text' as const,
                text: `[Instrução do sistema]: ${msg.content ?? ''}`,
              },
            ],
          });
        }
        continue;
      }

      if (msg.role === 'user') {
        rawMessages.push({
          role: 'user',
          content: msg.content ?? '',
        });
        continue;
      }

      if (msg.role === 'assistant') {
        const blocks: Anthropic.ContentBlockParam[] = [];

        if (msg.content) {
          blocks.push({ type: 'text' as const, text: msg.content });
        }

        if (msg.tool_calls) {
          for (const tc of msg.tool_calls) {
            blocks.push({
              type: 'tool_use' as const,
              id: tc.id,
              name: tc.function.name,
              input: JSON.parse(tc.function.arguments),
            });
          }
        }

        if (blocks.length > 0) {
          rawMessages.push({ role: 'assistant', content: blocks });
        }
        continue;
      }

      if (msg.role === 'tool') {
        // Tool results no Claude são blocos dentro de uma mensagem user
        rawMessages.push({
          role: 'user',
          content: [
            {
              type: 'tool_result' as const,
              tool_use_id: msg.tool_call_id ?? '',
              content: msg.content ?? '',
            },
          ],
        });
        continue;
      }
    }

    // Merge mensagens consecutivas do mesmo role
    // Claude exige alternância user/assistant
    const merged = this.mergeConsecutiveMessages(rawMessages);

    // Garantir que a conversa começa com user (Claude exige isso)
    if (merged.length > 0 && merged[0].role !== 'user') {
      merged.unshift({ role: 'user', content: '[Início da conversa]' });
    }

    return { systemPrompt, messages: merged };
  }

  /**
   * Merge mensagens consecutivas do mesmo role.
   * Claude rejeita sequências user-user ou assistant-assistant.
   */
  private mergeConsecutiveMessages(
    messages: Anthropic.MessageParam[],
  ): Anthropic.MessageParam[] {
    const merged: Anthropic.MessageParam[] = [];

    for (const msg of messages) {
      const last = merged[merged.length - 1];

      if (last && last.role === msg.role) {
        // Merge: converter ambos para array de blocos e concatenar
        const lastBlocks = this.toContentBlocks(last.content);
        const newBlocks = this.toContentBlocks(msg.content);
        last.content = [...lastBlocks, ...newBlocks];
      } else {
        merged.push({ ...msg });
      }
    }

    return merged;
  }

  /**
   * Normaliza content (string ou array de blocos) para array de blocos.
   */
  private toContentBlocks(
    content: Anthropic.MessageParam['content'],
  ): Anthropic.ContentBlockParam[] {
    if (typeof content === 'string') {
      return [{ type: 'text' as const, text: content }];
    }
    if (Array.isArray(content)) {
      return content as Anthropic.ContentBlockParam[];
    }
    return [];
  }

  /**
   * Converte tools do formato unificado (OpenAI-style) para formato Anthropic.
   *
   * OpenAI: { type: 'function', function: { name, description, parameters } }
   * Claude: { name, description, input_schema }
   */
  private convertTools(tools: LlmTool[]): Anthropic.Tool[] {
    return tools.map((tool) => ({
      name: tool.function.name,
      description: tool.function.description,
      input_schema: {
        type: 'object' as const,
        ...(tool.function.parameters as Record<string, unknown>),
      },
    }));
  }
}
