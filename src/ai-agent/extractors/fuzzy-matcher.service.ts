import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface ServiceMatchResult {
  id: string;
  name: string;
  confidence: number;
  requiresConfirmation: boolean;
}

/**
 * Serviço de matching fuzzy sem dependências externas.
 * Usa distância de Levenshtein normalizada + sinônimos dinâmicos do banco + fallback estático.
 */
@Injectable()
export class FuzzyMatcherService {
  private readonly logger = new Logger(FuzzyMatcherService.name);

  // ── Sinônimos estáticos (fallback quando não há sinônimos no banco) ──
  private static readonly STATIC_SYNONYMS: Record<string, string[]> = {
    'corte de cabelo': [
      'cortar cabelo',
      'cortar o cabelo',
      'corte cabelo',
      'cortada',
      'corte masculino',
      'corte feminino',
      'dar uma cortada',
      'aparar cabelo',
      'aparar o cabelo',
      'cortar',
    ],
    barba: [
      'fazer barba',
      'fazer a barba',
      'aparar barba',
      'aparar a barba',
      'barbear',
      'raspar barba',
    ],
    sobrancelha: [
      'fazer sobrancelha',
      'design sobrancelha',
      'design de sobrancelha',
      'sobrancelha masculina',
      'sobrancelha feminina',
    ],
    manicure: ['fazer unha', 'unhas', 'fazer as unhas', 'unha'],
    pedicure: ['fazer pe', 'pes', 'fazer os pes'],
    escova: [
      'escova progressiva',
      'progressiva',
      'escovar cabelo',
      'escovar o cabelo',
      'alisar',
      'alisamento',
    ],
    hidratacao: [
      'hidratar cabelo',
      'hidratar o cabelo',
      'hidratacao capilar',
      'tratamento capilar',
    ],
    limpeza: [
      'limpeza de pele',
      'limpeza facial',
      'limpar pele',
      'limpar a pele',
    ],
    depilacao: ['depilar', 'depilacao a laser', 'depilacao com cera', 'cera'],
    massagem: [
      'massagem relaxante',
      'massagem modeladora',
      'massoterapeuta',
      'massoterapia',
      'sessao de massagem',
    ],
    massoterapia: [
      'massagem',
      'massagem terapeutica',
      'massagem relaxante',
      'massagem modeladora',
      'sessao de massagem',
      'massoterapeuta',
    ],
    consulta: [
      'avaliacao',
      'avaliacao inicial',
      'primeira consulta',
      'consulta inicial',
    ],
    coloracao: [
      'pintar cabelo',
      'pintar o cabelo',
      'tintura',
      'colorir',
      'mechas',
      'luzes',
    ],
  };

  // Cache do mapa invertido estático: sinônimo → canônico
  private staticSynonymMap: Map<string, string> | null = null;

  // Cache de sinônimos dinâmicos por tenant: tenantId → { serviceId → sinônimos[], expiresAt }
  private synonymCache = new Map<
    string,
    { data: Map<string, string[]>; expiresAt: number }
  >();

  constructor(private prisma: PrismaService) {}

  // ── API principal: matching com sinônimos dinâmicos ──

  /**
   * Encontra o melhor match de serviço usando sinônimos dinâmicos do tenant + estáticos como fallback.
   * Se confidence ≥ 0.85, aprende o sinônimo automaticamente.
   */
  async findBestServiceMatchWithSynonyms<
    T extends { id: string; name: string },
  >(
    message: string,
    tenantId: string,
    candidates: T[],
  ): Promise<(T & { confidence: number }) | null> {
    const normMsg = this.normalize(message);
    if (!normMsg) return null;

    const dynamicSynonyms = await this.getSynonymsForTenant(tenantId);

    let best: (T & { confidence: number }) | null = null;

    for (const candidate of candidates) {
      const normName = this.normalize(candidate.name);

      // 1. Match exato por substring
      if (normMsg.includes(normName)) {
        const conf = 0.95;
        if (!best || conf > best.confidence) {
          best = { ...candidate, confidence: conf };
        }
        continue;
      }

      // 2. Match por sinônimo dinâmico do banco (prioridade)
      const dbSynonyms = dynamicSynonyms.get(candidate.id) ?? [];
      let matchedBySynonym = false;
      for (const syn of dbSynonyms) {
        if (normMsg.includes(syn)) {
          const conf = 0.93;
          if (!best || conf > best.confidence) {
            best = { ...candidate, confidence: conf };
          }
          matchedBySynonym = true;
          break;
        }
      }
      if (matchedBySynonym) continue;

      // 3. Match por sinônimo estático (fallback)
      const staticSyns = this.getStaticSynonymsFor(normName);
      let staticSynConf = 0;
      for (const syn of staticSyns) {
        if (normMsg.includes(syn)) {
          staticSynConf = 0.9;
          break;
        }
      }
      if (staticSynConf > 0) {
        if (!best || staticSynConf > best.confidence) {
          best = { ...candidate, confidence: staticSynConf };
        }
        continue;
      }

      // 4. Match por tokens (palavras compartilhadas)
      const tokenConf = this.tokenOverlapScore(normMsg, normName);
      if (tokenConf >= 0.4) {
        if (!best || tokenConf > best.confidence) {
          best = { ...candidate, confidence: tokenConf };
        }
        continue;
      }

      // 5. Levenshtein fuzzy nos tokens individuais do serviço
      const fuzzyConf = this.fuzzyTokenScore(normMsg, normName);
      if (fuzzyConf >= 0.4) {
        if (!best || fuzzyConf > best.confidence) {
          best = { ...candidate, confidence: fuzzyConf };
        }
      }
    }

    // Auto-learn: se match com alta confiança, salvar sinônimo
    if (best && best.confidence >= 0.85) {
      this.learnSynonym(tenantId, best.id, message).catch((err) =>
        this.logger.warn(
          `[FuzzyMatcher] Failed to learn synonym: ${err.message}`,
        ),
      );
    }

    return best;
  }

  /**
   * Encontra o melhor match de um serviço na mensagem do cliente (versão síncrona, sem DB).
   * Mantido para compatibilidade — prefira findBestServiceMatchWithSynonyms.
   */
  findBestServiceMatch<T extends { id: string; name: string }>(
    message: string,
    candidates: T[],
  ): (T & { confidence: number }) | null {
    const normMsg = this.normalize(message);
    if (!normMsg) return null;

    let best: (T & { confidence: number }) | null = null;

    for (const candidate of candidates) {
      const normName = this.normalize(candidate.name);
      const synonyms = this.getStaticSynonymsFor(normName);

      // 1. Match exato por substring
      if (normMsg.includes(normName)) {
        const conf = 0.95;
        if (!best || conf > best.confidence) {
          best = { ...candidate, confidence: conf };
        }
        continue;
      }

      // 2. Match por sinônimo estático
      let synonymConf = 0;
      for (const syn of synonyms) {
        if (normMsg.includes(syn)) {
          synonymConf = Math.max(synonymConf, 0.9);
          break;
        }
      }
      if (synonymConf > 0) {
        if (!best || synonymConf > best.confidence) {
          best = { ...candidate, confidence: synonymConf };
        }
        continue;
      }

      // 3. Match por tokens
      const tokenConf = this.tokenOverlapScore(normMsg, normName);
      if (tokenConf >= 0.4) {
        if (!best || tokenConf > best.confidence) {
          best = { ...candidate, confidence: tokenConf };
        }
        continue;
      }

      // 4. Levenshtein fuzzy
      const fuzzyConf = this.fuzzyTokenScore(normMsg, normName);
      if (fuzzyConf >= 0.4) {
        if (!best || fuzzyConf > best.confidence) {
          best = { ...candidate, confidence: fuzzyConf };
        }
      }
    }

    return best;
  }

  /**
   * Encontra melhor match de profissional na mensagem.
   */
  findBestProfessionalMatch<
    T extends { id: string; name: string; description?: string | null },
  >(message: string, candidates: T[]): (T & { confidence: number }) | null {
    const normMsg = this.normalize(message);
    if (!normMsg) return null;

    const msgTokens = normMsg.split(/\s+/);
    let best: (T & { confidence: number }) | null = null;

    for (const prof of candidates) {
      const normName = this.normalize(prof.name);
      const nameTokens = normName.split(/\s+/);
      const firstName = nameTokens[0];

      if (normMsg.includes(normName)) {
        const conf = 0.98;
        if (!best || conf > best.confidence) {
          best = { ...prof, confidence: conf };
        }
        continue;
      }

      if (firstName.length >= 3 && msgTokens.includes(firstName)) {
        const conf = 0.92;
        if (!best || conf > best.confidence) {
          best = { ...prof, confidence: conf };
        }
        continue;
      }

      if (firstName.length >= 3) {
        for (const token of msgTokens) {
          if (token.length >= 3) {
            const dist = this.levenshtein(token, firstName);
            const maxLen = Math.max(token.length, firstName.length);
            const sim = 1 - dist / maxLen;
            if (sim >= 0.75) {
              const conf = sim * 0.85;
              if (!best || conf > best.confidence) {
                best = { ...prof, confidence: conf };
              }
            }
          }
        }
      }
    }

    return best;
  }

  // ── Sinônimos dinâmicos do banco ──

  async getSynonymsForTenant(tenantId: string): Promise<Map<string, string[]>> {
    const cached = this.synonymCache.get(tenantId);
    if (cached && Date.now() < cached.expiresAt) return cached.data;

    const rows = await this.prisma.serviceSynonym.findMany({
      where: { tenantId },
      select: { serviceId: true, synonym: true },
    });

    const map = new Map<string, string[]>();
    for (const row of rows) {
      const list = map.get(row.serviceId) ?? [];
      list.push(this.normalize(row.synonym));
      map.set(row.serviceId, list);
    }

    this.synonymCache.set(tenantId, {
      data: map,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });

    return map;
  }

  async learnSynonym(
    tenantId: string,
    serviceId: string,
    rawText: string,
  ): Promise<void> {
    const normalized = this.normalize(rawText);
    // Não salvar textos muito curtos ou muito longos
    if (normalized.length < 3 || normalized.length > 100) return;

    try {
      await this.prisma.serviceSynonym.upsert({
        where: {
          tenantId_serviceId_synonym: {
            tenantId,
            serviceId,
            synonym: normalized,
          },
        },
        create: { tenantId, serviceId, synonym: normalized },
        update: {},
      });
      // Invalida cache do tenant
      this.synonymCache.delete(tenantId);
    } catch {
      // Unique constraint ou outro erro — ignorar silenciosamente
    }
  }

  // ── Algoritmos internos ──

  private tokenOverlapScore(a: string, b: string): number {
    const tokensA = new Set(a.split(/\s+/).filter((t) => t.length >= 2));
    const tokensB = new Set(b.split(/\s+/).filter((t) => t.length >= 2));

    if (tokensA.size === 0 || tokensB.size === 0) return 0;

    let matches = 0;
    for (const t of tokensA) {
      if (tokensB.has(t)) matches++;
    }

    const precision = matches / tokensA.size;
    const recall = matches / tokensB.size;
    if (precision + recall === 0) return 0;

    return (2 * precision * recall) / (precision + recall);
  }

  private fuzzyTokenScore(message: string, serviceName: string): number {
    const msgTokens = message.split(/\s+/).filter((t) => t.length >= 3);
    const svcTokens = serviceName.split(/\s+/).filter((t) => t.length >= 2);

    if (svcTokens.length === 0) return 0;

    let matchedCount = 0;
    for (const svcToken of svcTokens) {
      for (const msgToken of msgTokens) {
        const sim = this.levenshteinSimilarity(msgToken, svcToken);
        if (sim >= 0.7) {
          matchedCount++;
          break;
        }
      }
    }

    return (matchedCount / svcTokens.length) * 0.8;
  }

  private levenshteinSimilarity(a: string, b: string): number {
    const maxLen = Math.max(a.length, b.length);
    if (maxLen === 0) return 1;
    return 1 - this.levenshtein(a, b) / maxLen;
  }

  levenshtein(a: string, b: string): number {
    const m = a.length;
    const n = b.length;

    if (m === 0) return n;
    if (n === 0) return m;

    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    let curr = new Array<number>(n + 1);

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

  // ── Normalização ──

  normalize(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // ── Sinônimos estáticos (fallback) ──

  private getStaticSynonymsFor(normalizedServiceName: string): string[] {
    if (!this.staticSynonymMap) {
      this.staticSynonymMap = new Map<string, string>();
      for (const [canonical, syns] of Object.entries(
        FuzzyMatcherService.STATIC_SYNONYMS,
      )) {
        const normCanonical = this.normalize(canonical);
        this.staticSynonymMap.set(normCanonical, normCanonical);
        for (const syn of syns) {
          this.staticSynonymMap.set(this.normalize(syn), normCanonical);
        }
      }
    }

    const canonical = this.staticSynonymMap.get(normalizedServiceName);
    if (!canonical) return [];

    const results: string[] = [];
    for (const [syn, can] of this.staticSynonymMap.entries()) {
      if (can === canonical && syn !== normalizedServiceName) {
        results.push(syn);
      }
    }
    return results;
  }
}
