import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { FuzzyMatcherService } from './fuzzy-matcher.service';
import { DateParserService, ParsedDate } from './date-parser.service';
import { AiServiceClassifierService } from './ai-service-classifier.service';

export interface ExtractedIntent {
  service?: { id: string; name: string; confidence: number };
  professional?: { id: string; name: string; confidence: number };
  serviceMention?: string;
  serviceNeedsValidation?: boolean;
  date?: string; // YYYY-MM-DD
  period?: 'manha' | 'tarde' | 'noite';
  time?: string; // HH:mm
}

interface CachedService {
  id: string;
  name: string;
}

interface CachedProfessional {
  id: string;
  name: string;
  description?: string | null;
}

/**
 * Orquestra a extração de intenção da mensagem do cliente ANTES do LLM.
 * Fluxo de matching de serviço:
 *   1. Fuzzy matching com sinônimos dinâmicos (banco) + estáticos
 *   2. Se confidence < 0.60 → fallback para IA (prompt mínimo ~200 tokens)
 *   3. Auto-learn de sinônimos novos quando match >= 0.85
 */
@Injectable()
export class MessageIntentExtractorService {
  private readonly logger = new Logger(MessageIntentExtractorService.name);

  private static readonly SERVICE_HINT_KEYWORDS = [
    'massagem',
    'massoterapia',
    'massoterapeuta',
    'consulta',
    'avaliacao',
    'sessao',
    'fisioterapia',
    'psicologia',
    'terapia',
    'acupuntura',
    'drenagem',
    'corte',
    'barba',
    'manicure',
    'pedicure',
    'depilacao',
    'limpeza',
    'sobrancelha',
    'pilates',
    'yoga',
    'treino',
    'banho',
    'tosa',
    'mentoria',
  ];

  private static readonly SERVICE_HINT_STOPWORDS = new Set([
    'com',
    'para',
    'amanha',
    'hoje',
    'depois',
    'agora',
    'as',
    'a',
    'o',
    'os',
    'um',
    'uma',
    'do',
    'da',
    'no',
    'na',
    'pra',
    'pro',
    'que',
    'se',
    'tiver',
    'disponibilidade',
  ]);

  private static readonly SERVICE_HINT_ACTION_WORDS = new Set([
    'agendar',
    'marcar',
    'fazer',
    'quero',
    'gostaria',
    'preciso',
    'horario',
    'consulta',
    'atendimento',
    'sessao',
    'servico',
  ]);

  private static readonly GENERIC_SERVICE_TERMS = new Set([
    'agendamento',
    'agendar',
    'marcar',
    'horario',
    'hora',
    'data',
    'dia',
    'sessao',
    'consulta',
    'atendimento',
    'servico',
    'servicos',
    'ajuda',
    'informacao',
    'informacoes',
    'duvida',
    'duvidas',
    'valor',
    'preco',
  ]);

  /** Mensagens que são saudações ou intenções genéricas — não devem disparar classificação IA */
  private static readonly GREETING_OR_GENERIC =
    /^(?:(?:oi|ol[aá]|hey|boa?\s+(?:tarde|noite|dia|manh[aã])|e\s+a[ií])[\s,!.]*)+(?:tudo\s+(?:bem|bom|certo)[\s?!.]*)?(?:gostaria\s+de\s+(?:agendar|marcar)(?:\s+(?:uma?|um)\s+(?:sess[aã]o|consulta|hor[aá]rio|atendimento))?[\s,!.]*)?$/i;

  /** Mensagens de intenção genérica de agendar, sem citação de serviço específico */
  private static readonly GENERIC_BOOKING_INTENT =
    /^(?:gostaria\s+de\s+|quero\s+|preciso\s+)?(?:agendar|marcar)(?:\s+(?:um|uma|o|a))?(?:\s+(?:sess[aã]o|consulta|hor[aá]rio|atendimento))?[\s,!.?]*$/i;

  constructor(
    private prisma: PrismaService,
    private fuzzyMatcher: FuzzyMatcherService,
    private dateParser: DateParserService,
    private redis: RedisService,
    private aiClassifier: AiServiceClassifierService,
  ) {}

  /**
   * Extrai intenção da mensagem do cliente.
   * Carrega serviços e profissionais do tenant (com cache Redis) e faz matching.
   */
  async extract(
    message: string,
    tenantId: string,
    selectedServiceIds?: string[],
  ): Promise<ExtractedIntent> {
    const result: ExtractedIntent = {};
    const serviceMention = this.extractServiceMentionHint(message);

    // Não extrair de mensagens muito curtas (apenas saudações)
    if (message.trim().length < 3) return result;

    const [services, professionals] = await Promise.all([
      this.getServices(tenantId),
      this.getProfessionals(tenantId, selectedServiceIds),
    ]);

    // 1. Extrair serviço (se ainda não selecionado)
    if (!selectedServiceIds?.length && services.length > 0) {
      // 1a. Fuzzy matching com sinônimos dinâmicos do tenant
      const serviceMatch =
        await this.fuzzyMatcher.findBestServiceMatchWithSynonyms(
          message,
          tenantId,
          services,
        );

      if (serviceMatch && serviceMatch.confidence >= 0.6) {
        result.service = {
          id: serviceMatch.id,
          name: serviceMatch.name,
          confidence: serviceMatch.confidence,
        };
        this.logger.debug(
          `[IntentExtractor] Service match (fuzzy): "${serviceMatch.name}" (${(serviceMatch.confidence * 100).toFixed(0)}%)`,
        );
      } else {
        // 1b. Fallback: IA classifica com prompt mínimo
        // Guard: NÃO chamar IA para saudações/mensagens genéricas sem serviço específico
        const isGeneric =
          MessageIntentExtractorService.GREETING_OR_GENERIC.test(
            message.trim(),
          );
        if (!isGeneric) {
          const aiResult = await this.aiClassifier.classify(message, services);
          if (aiResult) {
            const svc = services.find((s) => s.id === aiResult.serviceId);
            if (svc) {
              result.service = {
                id: svc.id,
                name: svc.name,
                confidence: aiResult.confidence,
              };
              // Auto-learn para não chamar IA de novo na próxima vez
              this.fuzzyMatcher
                .learnSynonym(tenantId, svc.id, message)
                .catch((err) =>
                  this.logger.warn(
                    `[IntentExtractor] Failed to learn AI synonym: ${err.message}`,
                  ),
                );
              this.logger.debug(
                `[IntentExtractor] Service match (AI fallback): "${svc.name}" (${(aiResult.confidence * 100).toFixed(0)}%)`,
              );
            }
          }
        } else {
          this.logger.debug(
            `[IntentExtractor] Skipping AI classifier — generic/greeting message`,
          );
        }
      }
    }

    const hasReliableService =
      !!result.service && result.service.confidence >= 0.85;
    if (!selectedServiceIds?.length && serviceMention && !hasReliableService) {
      result.serviceMention = serviceMention;
      result.serviceNeedsValidation = true;
      this.logger.debug(
        `[IntentExtractor] Service mention requires validation: "${serviceMention}"`,
      );
    }

    // 2. Extrair profissional
    if (professionals.length > 1) {
      const profMatch = this.fuzzyMatcher.findBestProfessionalMatch(
        message,
        professionals,
      );
      if (profMatch && profMatch.confidence >= 0.6) {
        result.professional = {
          id: profMatch.id,
          name: profMatch.name,
          confidence: profMatch.confidence,
        };
        this.logger.debug(
          `[IntentExtractor] Professional match: "${profMatch.name}" (${(profMatch.confidence * 100).toFixed(0)}%)`,
        );
      }
    }

    // 3. Extrair data/período/horário
    const parsed: ParsedDate | null = this.dateParser.parse(message);
    if (parsed) {
      if (parsed.date) result.date = parsed.date;
      if (parsed.period) result.period = parsed.period;
      if (parsed.time) result.time = parsed.time;
      this.logger.debug(
        `[IntentExtractor] Date parsed: date=${parsed.date} period=${parsed.period} time=${parsed.time}`,
      );
    }

    return result;
  }

  private extractServiceMentionHint(message: string): string | null {
    const trimmed = message.trim();
    if (
      MessageIntentExtractorService.GREETING_OR_GENERIC.test(trimmed) ||
      MessageIntentExtractorService.GENERIC_BOOKING_INTENT.test(trimmed)
    ) {
      return null;
    }

    const normalized = this.normalizeText(message);
    if (!normalized) return null;

    const byCategory = normalized.match(
      /(?:sessao|consulta|servico)\s+de\s+([a-z\s]{3,40})/,
    );
    if (byCategory?.[1]) {
      const cleaned = this.cleanServiceHint(byCategory[1]);
      if (cleaned) return cleaned;
    }

    for (const keyword of MessageIntentExtractorService.SERVICE_HINT_KEYWORDS) {
      if (normalized.includes(keyword)) {
        return keyword;
      }
    }

    const byVerb = normalized.match(
      /(?:agendar|marcar|fazer|quero|gostaria(?:\s+de)?|preciso(?:\s+de)?)(?:\s+(?:um|uma|o|a))?\s+([a-z\s]{3,40})/,
    );
    if (byVerb?.[1]) {
      const cleaned = this.cleanServiceHint(byVerb[1]);
      if (cleaned) return cleaned;
    }

    return null;
  }

  private cleanServiceHint(rawHint: string): string | null {
    const truncated = this.normalizeText(rawHint)
      .split(/\b(?:com|para|pra|pro|amanha|hoje|as|no|na|se|quando)\b/)[0]
      .trim();

    const words = truncated
      .split(/\s+/)
      .filter((word) => word.length >= 3)
      .filter(
        (word) =>
          !MessageIntentExtractorService.SERVICE_HINT_STOPWORDS.has(word) &&
          !/^\d/.test(word) &&
          !word.includes('h'),
      )
      .slice(0, 3);

    while (
      words.length > 0 &&
      MessageIntentExtractorService.SERVICE_HINT_ACTION_WORDS.has(words[0])
    ) {
      words.shift();
    }

    if (!words.length) return null;

    const allGeneric = words.every((word) =>
      MessageIntentExtractorService.GENERIC_SERVICE_TERMS.has(word),
    );
    if (allGeneric) return null;

    if (
      words.length === 1 &&
      MessageIntentExtractorService.GENERIC_SERVICE_TERMS.has(words[0])
    ) {
      return null;
    }

    return words.join(' ');
  }

  private normalizeText(value: string): string {
    return (value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // ── Cache de serviços e profissionais ──

  private async getServices(tenantId: string): Promise<CachedService[]> {
    const cacheKey = `cache:services:${tenantId}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {
        // ignore
      }
    }

    const services = await this.prisma.service.findMany({
      where: { tenantId, isActive: true, deletedAt: null },
      select: { id: true, name: true },
    });

    await this.redis.set(cacheKey, JSON.stringify(services), 300);
    return services;
  }

  private async getProfessionals(
    tenantId: string,
    selectedServiceIds?: string[],
  ): Promise<CachedProfessional[]> {
    const cacheKey = selectedServiceIds?.length
      ? `cache:professionals:${tenantId}:${selectedServiceIds.sort().join(',')}`
      : `cache:professionals:${tenantId}`;

    const cached = await this.redis.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {
        // ignore
      }
    }

    const where: any = {
      tenantId,
      isActive: true,
      deletedAt: null,
    };

    if (selectedServiceIds?.length) {
      where.services = {
        some: { serviceId: { in: selectedServiceIds } },
      };
    }

    const professionals = await this.prisma.professional.findMany({
      where,
      select: { id: true, name: true, description: true },
    });

    await this.redis.set(cacheKey, JSON.stringify(professionals), 300);
    return professionals;
  }
}
