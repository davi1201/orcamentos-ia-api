// src/ai-agent/guards/response-validator.service.ts
import { Injectable, Logger } from '@nestjs/common';

/**
 * Valida e sanitiza respostas da LLM antes de enviar ao WhatsApp.
 * Anti-alucinação, formatação, truncamento.
 */
@Injectable()
export class ResponseValidatorService {
  private readonly logger = new Logger(ResponseValidatorService.name);

  validate(
    response: string,
    context: {
      allowedUrls?: string[];
      tenantName?: string;
      isFirstResponse?: boolean;
      enforceGreeting?: boolean;
      maxTimeOptions?: number;
      latestUserText?: string;
    },
  ): { content: string; wasModified: boolean } {
    let cleaned = response;
    let modified = false;

    // 1. Corrigir formatação Markdown inválida para WhatsApp
    if (cleaned.includes('**')) {
      cleaned = cleaned.replace(/\*\*/g, '*');
      modified = true;
    }

    // 2. Remover headers Markdown
    const headerRegex = /^#{1,6}\s+/gm;
    if (headerRegex.test(cleaned)) {
      cleaned = cleaned.replace(headerRegex, '');
      modified = true;
    }

    // 3. Remover code blocks
    if (cleaned.includes('```')) {
      cleaned = cleaned.replace(/```[\s\S]*?```/g, (match) => {
        return match.replace(/```\w*\n?/g, '').replace(/```/g, '');
      });
      modified = true;
    }

    // 4. Truncar respostas muito longas (WhatsApp: ~4096)
    if (cleaned.length > 3800) {
      cleaned = cleaned.substring(0, 3700) + '\n\nComo posso ajudar mais?';
      modified = true;
    }

    // 5. Verificar URLs não-autorizadas (anti-alucinação de links)
    const urlRegex = /https?:\/\/[^\s)]+/g;
    const urls = cleaned.match(urlRegex) || [];
    const allowedDomains = [
      'google.com/maps',
      'maps.google',
      'wa.me',
      'asaas.com',
      'sandbox.asaas.com',
      ...(context.allowedUrls || []),
    ];

    for (const url of urls) {
      const isAllowed =
        allowedDomains.some((d) => url.includes(d)) ||
        (context.allowedUrls || []).includes(url);
      if (!isAllowed) {
        cleaned = cleaned.replace(url, '[link indisponível]');
        modified = true;
        this.logger.warn(
          `[ResponseValidator] Removed hallucinated URL: ${url}`,
        );
      }
    }

    // 6. Remover linhas vazias excessivas (mais de 2 seguidas)
    const excessiveNewlines = /\n{4,}/g;
    if (excessiveNewlines.test(cleaned)) {
      cleaned = cleaned.replace(excessiveNewlines, '\n\n\n');
      modified = true;
    }

    // 7. Normalizar listas numeradas para listas sem enumeração
    // Ex.: "1) Serviço" -> "- Serviço" | "2. Categoria" -> "- Categoria"
    const numberedLineRegex = /^(\s*)\d{1,2}[\)\.:\-]\s+/gm;
    if (numberedLineRegex.test(cleaned)) {
      cleaned = cleaned.replace(numberedLineRegex, '$1- ');
      modified = true;
    }

    // 8. Converter horários de "HH:MM" para formato WhatsApp-friendly "Xh" / "XhMM"
    // Ex: "11:00" → "11h", "14:30" → "14h30", "9:45" → "9h45"
    // Ignora padrões que não são horários (ex: proporções, IDs)
    const timeFormatRegex = /\b(\d{1,2}):(\d{2})\b/g;
    if (timeFormatRegex.test(cleaned)) {
      cleaned = cleaned.replace(
        /\b(\d{1,2}):(\d{2})\b/g,
        (_match, hour, min) => {
          const h = parseInt(hour, 10);
          if (h > 23) return _match; // Não é horário válido
          return min === '00' ? `${h}h` : `${h}h${min}`;
        },
      );
      modified = true;
    }

    // 9. Limitar quantidade de horários exibidos para reduzir overload no cliente
    const maxTimeOptions = context.maxTimeOptions || 0;
    if (maxTimeOptions > 0) {
      let timeCount = 0;
      const limited = cleaned.replace(
        /\*?\b\d{1,2}h(?:\d{2})?\b\*?/g,
        (time) => {
          timeCount++;
          return timeCount <= maxTimeOptions ? time : '';
        },
      );

      if (limited !== cleaned) {
        cleaned = limited
          .replace(/\*\s*,\s*\*/g, '')
          .replace(/\*\s*\*/g, '')
          .replace(/,\s*,+/g, ', ')
          .replace(/\s+,/g, ',')
          .replace(/\s{2,}/g, ' ')
          .replace(/\n[ \t]+/g, '\n')
          .replace(/(^|\n)\s*,\s*/g, '$1')
          .replace(/,\s*(\n|$)/g, '$1');
        modified = true;
      }
    }

    // 10. Nunca verbalizar "ausência de pacotes": seguir fluxo avulso sem fricção
    const noPackagePattern =
      /(?:neste momento\s*)?n[ãa]o\s+(?:temos|h[áa]|existem)\s+pacotes?[^.\n!?]*[.!?]?|nenhum\s+pacote[^.\n!?]*[.!?]?/gi;
    if (noPackagePattern.test(cleaned)) {
      cleaned = cleaned.replace(
        noPackagePattern,
        'Podemos seguir normalmente com o agendamento avulso. ',
      );
      cleaned = cleaned.replace(/(agendamento avulso\.\s*){2,}/gi, '$1');
      modified = true;
    }

    // 11. Garantir saudação na primeira resposta quando exigido
    if (context.enforceGreeting && context.isFirstResponse) {
      const hasGreeting =
        /^\s*(?:[^a-zA-Z0-9\n]*\s*)?(oi|ol[aá]|bom dia|boa tarde|boa noite)\b/i.test(
          cleaned,
        );

      if (!hasGreeting) {
        const hour = new Date().getHours();
        const greeting =
          hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
        cleaned = `${greeting}!\n\n${cleaned}`;
        modified = true;
      }
    }

    // 12. Espelhar saudação do usuário quando houver cumprimento explícito
    // (mesmo que não seja a primeira resposta da sessão)
    const userGreetingMatch = (context.latestUserText || '')
      .trim()
      .match(/\b(bom dia|boa tarde|boa noite|oi|ol[aá])\b/i);
    if (context.enforceGreeting && userGreetingMatch) {
      const hasGreeting =
        /^\s*(?:[^a-zA-Z0-9\n]*\s*)?(oi|ol[aá]|bom dia|boa tarde|boa noite)\b/i.test(
          cleaned,
        );
      if (!hasGreeting) {
        const raw = userGreetingMatch[1].toLowerCase();
        const mirrored =
          raw === 'oi'
            ? 'Oi'
            : raw.startsWith('ol')
              ? 'Olá'
              : raw === 'bom dia'
                ? 'Bom dia'
                : raw === 'boa tarde'
                  ? 'Boa tarde'
                  : 'Boa noite';
        cleaned = `${mirrored}!\n\n${cleaned}`;
        modified = true;
      }
    }

    return { content: cleaned.trim(), wasModified: modified };
  }
}
