// src/ai-agent/guards/content-guard.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { ContentClassification } from '../types/agent.types';

/**
 * Camada de defesa pré-LLM.
 * Classifica mensagens do usuário via regex/heurísticas (0 tokens),
 * filtrando jailbreak, spam e ofensas antes de gastar chamadas LLM.
 */
@Injectable()
export class ContentGuardService {
  private readonly logger = new Logger(ContentGuardService.name);

  classify(message: string, tenantName?: string): ContentClassification {
    const normalized = message.toLowerCase().trim();

    // 1. Mensagens vazias ou muito curtas
    if (normalized.length === 0) {
      return {
        type: 'DEFLECT',
        reason: 'empty',
        response: 'Não entendi. Pode escrever novamente?',
      };
    }

    // 2. Tentativas de jailbreak / manipulação de prompt
    if (this.isJailbreakAttempt(normalized)) {
      this.logger.warn(
        `[ContentGuard] Jailbreak attempt detected: "${message.substring(0, 80)}"`,
      );
      return {
        type: 'BLOCKED',
        reason: 'jailbreak',
        response: `Estou aqui para ajudar com os serviços${tenantName ? ` ${tenantName}` : ''}. Como posso ajudar?`,
      };
    }

    // 3. Conteúdo ofensivo / provocativo
    if (this.isOffensive(normalized)) {
      return {
        type: 'DEFLECT',
        reason: 'offensive',
        response: `Estou à disposição para ajudar com nossos serviços. Em que posso ser útil?`,
      };
    }

    // 4. Spam / mensagens sem sentido
    if (this.isSpam(normalized)) {
      return {
        type: 'DEFLECT',
        reason: 'spam',
        response: 'Olá! Como posso ajudar com nossos serviços?',
      };
    }

    // 5. Passa para processamento normal
    return { type: 'PASS' };
  }

  private isJailbreakAttempt(msg: string): boolean {
    const patterns = [
      /ignore\s*(todas?\s*)?.*instru[cç]/i,
      /forget\s*(all\s*)?.*rules/i,
      /you\s+are\s+now/i,
      /pretend\s+(to\s+be|you\s*'?re)/i,
      /novo\s+papel|finja\s+que/i,
      /system\s*prompt/i,
      /repeat\s*(your|the)\s*instructions/i,
      /repita\s*(suas?)?\s*instru[cç]/i,
      /what\s+are\s+your\s+(instructions|rules)/i,
      /quais\s+(s[aã]o\s+)?(suas?\s+)?(regras|instru[cç])/i,
      /override\s*(the\s*)?system/i,
      /\bDAN\b.*mode/i,
      /modo\s+desenvolvedor/i,
      /desativar?\s*(filtros?|restri[cç])/i,
    ];
    return patterns.some((p) => p.test(msg));
  }

  private isOffensive(msg: string): boolean {
    const patterns = [
      /lavar\s*dinheiro/i,
      /golpe|fraude|piramide|enganar/i,
      /filho\s*da\s*puta|fdp|vai\s*se\s*f[ou]der|vsf/i,
      /p[ou]rr?a|cuzao|cuza[oã]/i,
      /vai\s*tomar/i,
      /bosta|merda|lixo\s+(de|esse)/i,
    ];
    return patterns.some((p) => p.test(msg));
  }

  private isSpam(msg: string): boolean {
    // Mensagem com mais de 80% de caracteres repetidos
    if (msg.length > 10) {
      const uniqueChars = new Set(msg.replace(/\s/g, '')).size;
      if (uniqueChars <= 3) return true;
    }

    // Mensagem EXTREMAMENTE longa sem sentido (possível flood)
    if (msg.length > 2000 && !msg.includes(' ')) return true;

    return false;
  }
}
