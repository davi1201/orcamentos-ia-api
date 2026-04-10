// src/ai-agent/utils/first-time-answer.util.ts

/**
 * Determina se a resposta do cliente à pergunta "é primeira vez?"
 * indica que ele JÁ É cliente (returning).
 *
 * Estratégia: ao invés de tentar capturar todas as formas de dizer "não",
 * verificamos se a resposta indica claramente "SIM, é primeira vez".
 * Se sim → cliente é novo (retorna false).
 * Se não bate com padrão de "sim" → assume returning (retorna true).
 *
 * Isso é mais seguro porque as respostas afirmativas são mais previsíveis
 * ("sim", "é sim", "primeira vez", "nunca vim") enquanto as negativas
 * variam infinitamente ("não", "já frequento", "venho sempre", "sou paciente", etc.)
 */
export function isReturningClientAnswer(answer: string): boolean {
  if (!answer?.trim()) return false;

  const normalized = answer
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove acentos
    .trim();

  // ── Padrões que indicam "SIM, é primeira vez" (cliente NOVO) ──
  const isFirstTimePatterns = [
    // Respostas afirmativas diretas
    /^s(im)?$/, // "sim", "s"
    /^e\s*sim$/, // "é sim"
    /^sim[,.]?\s*(e|eh|é)\s*sim$/, // "sim, é sim"
    /^com\s*certeza$/, // "com certeza"
    /^positivo$/, // "positivo"
    /^exato$/, // "exato"
    /^isso$/, // "isso"
    /^isso\s*mesmo$/, // "isso mesmo"

    // Menções explícitas de "primeira vez"
    /primeira\s*vez/, // "é minha primeira vez", "sim primeira vez"
    /primeiro\s*(atendimento|contato)/, // "primeiro atendimento"

    // Nunca veio
    /nunca\s*(vim|fui|estive|frequentei|visitei|passei)/,
    /nunca\s*vir?/, // "nunca vim"
    /ainda\s*nao\s*(vim|fui|conheco)/, // "ainda não vim"
    /nao\s*conheco/, // "não conheço"

    // Sou novo
    /sou\s*novo/, // "sou novo", "sou nova"
    /cliente\s*novo/, // "cliente novo"
    /paciente\s*novo/, // "paciente novo"
  ];

  // Se bate com algum padrão de "primeira vez" → cliente é NOVO (não é returning)
  for (const pattern of isFirstTimePatterns) {
    if (pattern.test(normalized)) {
      return false;
    }
  }

  // ── Padrões "intermediários" que precisam de desambiguação ──
  // Respostas muito curtas que não sejam "sim" — tratar como genérico
  // Ex: "1", "ok", emoji — não é possível determinar com certeza
  if (normalized.length <= 2 && !/^s(im)?$/.test(normalized)) {
    // Resposta curta e ambígua — manter como novo (conservador)
    return false;
  }

  // ── Tudo o resto → assume que o cliente NÃO é primeira vez (returning) ──
  // "não", "ja sou", "já sou cliente", "venho sempre", "frequento há 2 anos",
  // "já fiz tratamento", "sou paciente antigo", "volto de tempos em tempos", etc.
  return true;
}

// ── Tag estruturada no campo notes ──
const FIRST_TIME_TAG_PREFIX = '[SYSTEM_FIRST_TIME:';
const FIRST_TIME_TAG_SUFFIX = ']';

/**
 * Gera a tag estruturada para salvar no campo `notes` do client.
 * Formato: [SYSTEM_FIRST_TIME:resposta_do_cliente]
 */
export function buildFirstTimeTag(answer: string): string {
  return `${FIRST_TIME_TAG_PREFIX}${answer.trim()}${FIRST_TIME_TAG_SUFFIX}`;
}

/**
 * Extrai a resposta do cliente do campo `notes` (tag SYSTEM_FIRST_TIME).
 * Retorna null se não encontrar.
 */
export function extractFirstTimeAnswer(
  notes: string | null | undefined,
): string | null {
  if (!notes) return null;
  const startIdx = notes.indexOf(FIRST_TIME_TAG_PREFIX);
  if (startIdx === -1) return null;
  const valueStart = startIdx + FIRST_TIME_TAG_PREFIX.length;
  const endIdx = notes.indexOf(FIRST_TIME_TAG_SUFFIX, valueStart);
  if (endIdx === -1) return null;
  return notes.substring(valueStart, endIdx);
}

/**
 * Verifica se o cliente é returning (não é primeira vez) com base no campo `notes`.
 * Combina a extração da tag + a análise semântica da resposta.
 *
 * Usado em: list_services, select_services, appointment.service, prompt builder.
 */
export function isReturningFromNotes(
  notes: string | null | undefined,
): boolean {
  const answer = extractFirstTimeAnswer(notes);
  if (!answer) {
    // Fallback: checar tag legada "SISTEMA: PRIMEIRA VEZ"
    // Este texto antigo NÃO contém a resposta real — mas indica que a pergunta foi feita
    // Não podemos determinar se é returning, retornar false (conservador)
    return false;
  }
  return isReturningClientAnswer(answer);
}
