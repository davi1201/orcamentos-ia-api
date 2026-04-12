import { Injectable, Logger } from '@nestjs/common';
import { LlmGatewayService } from '../llm';

interface ClassifiableService {
  id: string;
  name: string;
}

interface ClassificationResult {
  serviceId: string;
  confidence: number;
}

/**
 * Fallback de classificação via IA quando o fuzzy matcher não encontra
 * match com confidence suficiente (< 0.60).
 *
 * Usa prompt mínimo (~200 tokens) com o modelo ativo no gateway para classificar
 * qual serviço o cliente está pedindo.
 */
@Injectable()
export class AiServiceClassifierService {
  private readonly logger = new Logger(AiServiceClassifierService.name);

  private static readonly SERVICE_CONCEPTS: Record<string, string> = {
    massagem: 'massoterapia',
    massagens: 'massoterapia',
    massoterapeuta: 'massoterapia',
    massoterapeutica: 'massoterapia',
    massoterapico: 'massoterapia',
    massoterapia: 'massoterapia',
  };

  private static readonly STOPWORDS = new Set([
    'de',
    'da',
    'do',
    'das',
    'dos',
    'a',
    'o',
    'as',
    'os',
    'um',
    'uma',
    'para',
    'com',
    'e',
  ]);

  constructor(private llm: LlmGatewayService) {}

  async classify(
    message: string,
    services: ClassifiableService[],
  ): Promise<ClassificationResult | null> {
    if (!services.length) return null;

    const serviceList = services.map((s) => `${s.id}|${s.name}`).join('\n');

    try {
      const response = await this.llm.call({
        messages: [
          {
            role: 'system',
            content:
              'Classifique qual serviço o cliente pediu. Responda APENAS o id do serviço EXATO. Se não houver correspondência clara, responda "none". Nunca chute.',
          },
          {
            role: 'user',
            content:
              `Mensagem: "${message}"\n\nServiços:\n${serviceList}\n\n` +
              'Responda somente com um id da lista ou "none":',
          },
        ],
        tools: [],
        maxTokens: 50,
        temperature: 0,
        metadata: {
          intent: 'SERVICE_CLASSIFIER',
        },
      });

      const text = response.content?.trim();
      if (!text || text === 'none') return null;

      // Extrair UUID da resposta (pode ter texto extra)
      const uuidMatch = text.match(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
      );
      const matchedId = uuidMatch ? uuidMatch[0] : text;

      const matched = services.find((s) => s.id === matchedId);
      if (!matched) return null;

      if (!this.hasLexicalEvidence(message, matched.name)) {
        this.logger.debug(
          `[AiClassifier] Rejected low-evidence match: "${matched.name}" for message: "${message}"`,
        );
        return null;
      }

      this.logger.debug(
        `[AiClassifier] AI classified service: "${matched.name}" for message: "${message}"`,
      );

      return { serviceId: matched.id, confidence: 0.62 };
    } catch (err) {
      this.logger.warn(`[AiClassifier] Classification failed: ${err.message}`);
      return null;
    }
  }

  private hasLexicalEvidence(message: string, serviceName: string): boolean {
    const msgTokens = this.tokenize(message).map((t) => this.toConcept(t));
    const serviceTokens = this.tokenize(serviceName).map((t) =>
      this.toConcept(t),
    );
    if (!msgTokens.length || !serviceTokens.length) return false;

    for (const serviceToken of serviceTokens) {
      for (const msgToken of msgTokens) {
        if (msgToken === serviceToken) return true;

        if (
          msgToken.length >= 5 &&
          serviceToken.length >= 5 &&
          this.similarity(msgToken, serviceToken) >= 0.8
        ) {
          return true;
        }
      }
    }

    return false;
  }

  private toConcept(token: string): string {
    return AiServiceClassifierService.SERVICE_CONCEPTS[token] || token;
  }

  private tokenize(value: string): string[] {
    return (value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length >= 3)
      .filter((token) => !AiServiceClassifierService.STOPWORDS.has(token));
  }

  private similarity(a: string, b: string): number {
    const dist = this.levenshtein(a, b);
    const maxLen = Math.max(a.length, b.length);
    if (!maxLen) return 0;
    return 1 - dist / maxLen;
  }

  private levenshtein(a: string, b: string): number {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;

    let prev = new Array(n + 1);
    let curr = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;

    for (let i = 1; i <= m; i++) {
      curr[0] = i;
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      [prev, curr] = [curr, prev];
    }

    return prev[n];
  }
}
