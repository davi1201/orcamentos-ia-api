// src/ai-agent/utils/context-window.util.ts
import { LlmMessage } from '../llm/index';

/**
 * Monta a janela de contexto a partir do histórico,
 * limitando pelo número máximo de caracteres (~tokens).
 */
export function buildContextWindow(
  history: LlmMessage[],
  maxChars = 16000,
): LlmMessage[] {
  let total = 0;
  const selected: LlmMessage[] = [];

  for (let i = history.length - 1; i >= 0; i--) {
    const chars = history[i].content?.length || 0;
    if (total + chars > maxChars) break;
    selected.unshift(history[i]);
    total += chars;
  }

  return selected;
}

/**
 * Comprime tool results volumosos que já foram processados pelo LLM em rounds
 * anteriores. Mantém os resultados do round atual intactos para que o LLM
 * possa processá-los, mas substitui resultados antigos por resumos curtos.
 *
 * Isso evita que o array aiMessages cresça geometricamente entre rounds.
 */
const TOOL_COMPRESS_THRESHOLD = 500; // chars — abaixo disso não vale comprimir

export function compressOldToolResults(
  aiMessages: LlmMessage[],
  currentRoundStartIdx: number,
): void {
  for (let i = 0; i < currentRoundStartIdx; i++) {
    const msg = aiMessages[i];
    if (msg.role !== 'tool' || !msg.content) continue;
    if (msg.content.length <= TOOL_COMPRESS_THRESHOLD) continue;

    // Extrair info resumida do resultado
    try {
      const parsed = JSON.parse(msg.content);

      if (parsed.slots) {
        // get_available_slots — preservar contagem e range de horários
        const first = parsed.slots[0]?.time || '?';
        const last = parsed.slots[parsed.slots.length - 1]?.time || '?';
        msg.content = JSON.stringify({
          _compressed: true,
          totalSlots: parsed.totalSlots ?? parsed.slots.length,
          timeRange: `${first}-${last}`,
          serviceIdUsed: parsed.serviceIdUsed,
        });
      } else if (Array.isArray(parsed) && parsed[0]?.serviceId) {
        // list_services — preservar nomes e IDs
        msg.content = JSON.stringify({
          _compressed: true,
          totalServices: parsed.length,
          services: parsed.map((s: any) => ({
            serviceId: s.serviceId,
            name: s.name,
            price: s.price,
          })),
        });
      } else if (parsed.services && Array.isArray(parsed.services)) {
        // list_services paginado
        msg.content = JSON.stringify({
          _compressed: true,
          total: parsed.total ?? parsed.services.length,
          services: parsed.services.map((s: any) => ({
            serviceId: s.serviceId,
            name: s.name,
            price: s.price,
          })),
        });
      } else if (parsed.error) {
        // Erros — manter compactos como estão
        continue;
      } else if (parsed.success !== undefined) {
        // Resultados de write ops (update, cancel, etc) — já pequenos, manter
        continue;
      } else {
        // Genérico: truncar conteúdo
        const truncated = msg.content.substring(0, TOOL_COMPRESS_THRESHOLD);
        msg.content = truncated + '... [truncado para economia de tokens]';
      }
    } catch {
      // Não é JSON — truncar texto
      if (msg.content.length > TOOL_COMPRESS_THRESHOLD) {
        msg.content =
          msg.content.substring(0, TOOL_COMPRESS_THRESHOLD) + '... [truncado]';
      }
    }
  }
}

/**
 * Salva debug de prompt em arquivo (condicional à env var AI_DEBUG).
 */
export function writeDebugPrompt(
  label: string,
  round: number,
  messages: LlmMessage[],
  tools: any[],
  tenantId?: string,
  phone?: string,
): void {
  if (process.env.AI_DEBUG !== 'true') return;

  try {
    const fs = require('fs');
    const path = require('path');
    const suffix =
      tenantId && phone
        ? `_${tenantId.substring(0, 8)}_${phone}`
        : tenantId
          ? `_${tenantId.substring(0, 8)}`
          : '';
    const debugPath = path.join(process.cwd(), `debug_ai_prompt${suffix}.txt`);

    let text = `================================================================================\n`;
    text += `LLM CALL ROUND: ${round} | ${label} | TIMESTAMP: ${new Date().toISOString()}\n`;
    text += `================================================================================\n\n`;

    text += `[MESSAGES]\n`;
    messages.forEach((msg) => {
      text += `--------------------------------------------------------------------------------\n`;
      text += `ROLE: ${msg.role}\n`;
      if (msg.tool_call_id) text += `TOOL_CALL_ID: ${msg.tool_call_id}\n`;
      if (msg.tool_calls)
        text += `TOOL_CALLS: ${JSON.stringify(msg.tool_calls, null, 2)}\n`;
      text += `CONTENT:\n${msg.content || '(empty)'}\n\n`;
    });

    text += `\n[AVAILABLE TOOLS]\n`;
    tools.forEach((tool) => {
      text += `- ${tool.function.name}: ${tool.function.description?.trim() || ''}\n`;
    });

    fs.writeFileSync(debugPath, text);
  } catch {
    // Silently ignore debug write failures
  }
}

/**
 * Formata o debug de um round LLM para armazenamento estruturado.
 */
export function formatDebugRound(
  label: string,
  round: number,
  messages: LlmMessage[],
  tools: any[],
  response?: { content?: string; toolCalls?: any[]; finishReason?: string },
): Record<string, any> {
  return {
    round,
    label,
    timestamp: new Date().toISOString(),
    systemPrompt:
      messages.find((m) => m.role === 'system')?.content?.substring(0, 5000) ||
      '',
    messageCount: messages.length,
    messages: messages.map((m) => ({
      role: m.role,
      contentPreview: m.content?.substring(0, 500) || '',
      toolCallId: m.tool_call_id,
      toolCalls: m.tool_calls,
    })),
    tools: tools.map((t) => t.function.name),
    response: response
      ? {
          finishReason: response.finishReason,
          contentPreview: response.content?.substring(0, 500) || '',
          toolCalls: response.toolCalls,
        }
      : undefined,
  };
}
