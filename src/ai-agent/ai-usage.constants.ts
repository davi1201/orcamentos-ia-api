// Pricing per million tokens (MTok) in USD
// Source: https://docs.anthropic.com/en/docs/about-claude/models
export const AI_PRICING: Record<
  string,
  {
    inputPerMTok: number;
    outputPerMTok: number;
    cacheWritePerMTok: number;
    cacheReadPerMTok: number;
  }
> = {
  'claude-haiku-4-5-20251001': {
    inputPerMTok: 1.0,
    outputPerMTok: 5.0,
    cacheWritePerMTok: 1.25,
    cacheReadPerMTok: 0.1,
  },
};

const DEFAULT_PRICING = AI_PRICING['claude-haiku-4-5-20251001'];

export function estimateCostUsd(
  model: string,
  usage: {
    promptTokens: number;
    completionTokens: number;
    cacheWriteTokens?: number;
    cacheReadTokens?: number;
  },
): number {
  const pricing = AI_PRICING[model] ?? DEFAULT_PRICING;
  const inputTokens =
    usage.promptTokens -
    (usage.cacheWriteTokens ?? 0) -
    (usage.cacheReadTokens ?? 0);
  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * pricing.inputPerMTok +
    (usage.completionTokens / 1_000_000) * pricing.outputPerMTok +
    ((usage.cacheWriteTokens ?? 0) / 1_000_000) * pricing.cacheWritePerMTok +
    ((usage.cacheReadTokens ?? 0) / 1_000_000) * pricing.cacheReadPerMTok;
  return Math.round(cost * 1_000_000) / 1_000_000; // 6 decimal precision
}
