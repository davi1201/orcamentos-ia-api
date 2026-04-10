import { Injectable } from '@nestjs/common';

export interface ParsedDate {
  date: string; // YYYY-MM-DD
  period?: 'manha' | 'tarde' | 'noite';
  time?: string; // HH:mm
}

/**
 * Parser de datas, períodos e horários em português brasileiro.
 * Sem dependências externas — usa regex + aritmética de datas.
 */
@Injectable()
export class DateParserService {
  private static readonly WEEKDAYS: Record<string, number> = {
    domingo: 0,
    segunda: 1,
    'segunda-feira': 1,
    'segunda feira': 1,
    terca: 2,
    'terca-feira': 2,
    'terca feira': 2,
    quarta: 3,
    'quarta-feira': 3,
    'quarta feira': 3,
    quinta: 4,
    'quinta-feira': 4,
    'quinta feira': 4,
    sexta: 5,
    'sexta-feira': 5,
    'sexta feira': 5,
    sabado: 6,
  };

  private static readonly MONTHS: Record<string, number> = {
    janeiro: 0,
    fevereiro: 1,
    marco: 2,
    abril: 3,
    maio: 4,
    junho: 5,
    julho: 6,
    agosto: 7,
    setembro: 8,
    outubro: 9,
    novembro: 10,
    dezembro: 11,
  };

  /**
   * Extrai data, período e horário de uma mensagem em PT-BR.
   */
  parse(message: string): ParsedDate | null {
    const norm = this.normalizeForDate(message);
    const now = this.getBrtNow();

    const date = this.extractDate(norm, now);
    const period = this.extractPeriod(norm);
    const time = this.extractTime(norm);

    if (!date && !period && !time) return null;

    return {
      date: date || this.formatDate(now),
      period: period || undefined,
      time: time || undefined,
    };
  }

  /**
   * Extrai apenas o período da mensagem.
   */
  extractPeriodOnly(message: string): 'manha' | 'tarde' | 'noite' | null {
    return this.extractPeriod(this.normalizeForDate(message));
  }

  /**
   * Extrai apenas o horário da mensagem.
   */
  extractTimeOnly(message: string): string | null {
    return this.extractTime(this.normalizeForDate(message));
  }

  // ── Extração de data ──

  private extractDate(norm: string, now: Date): string | null {
    // "hoje"
    if (/\bhoje\b/.test(norm)) {
      return this.formatDate(now);
    }

    // "amanhã" / "amanha"
    if (/\bamanh[aã]\b/.test(norm)) {
      return this.formatDate(this.addDays(now, 1));
    }

    // "depois de amanhã"
    if (/\bdepois de amanh[aã]\b/.test(norm)) {
      return this.formatDate(this.addDays(now, 2));
    }

    // "semana que vem" / "proxima semana"
    if (/\b(semana que vem|proxima semana)\b/.test(norm)) {
      // Próxima segunda-feira
      const daysToMonday = (1 - now.getDay() + 7) % 7 || 7;
      return this.formatDate(this.addDays(now, daysToMonday));
    }

    // "próxima/próximo [dia da semana]" ou "[dia da semana]" ou "[dia da semana] que vem"
    for (const [dayName, dayNum] of Object.entries(
      DateParserService.WEEKDAYS,
    )) {
      // "proxima segunda", "na segunda", "segunda que vem", "segunda"
      const patterns = [
        new RegExp(`\\b(?:proxim[oa]|pr[oó]xim[oa])\\s+${dayName}\\b`),
        new RegExp(`\\b${dayName}\\s+que\\s+vem\\b`),
        new RegExp(`\\bna\\s+${dayName}\\b`),
        new RegExp(`\\bno\\s+${dayName}\\b`),
        new RegExp(`\\b${dayName}\\b`),
      ];

      for (const pattern of patterns) {
        if (pattern.test(norm)) {
          const isNextWeek =
            /proxim|que vem/.test(norm) &&
            (patterns[0].test(norm) || patterns[1].test(norm));
          return this.formatDate(this.getNextWeekday(now, dayNum, isNextWeek));
        }
      }
    }

    // "dia DD" ou "dia DD/MM" ou "DD/MM" ou "DD de [mês]"
    const dayMonthMatch = norm.match(
      /\bdia\s+(\d{1,2})(?:\s*(?:\/|de)\s*(\d{1,2}|\w+))?\b/,
    );
    if (dayMonthMatch) {
      return this.resolveDayMonth(
        parseInt(dayMonthMatch[1]),
        dayMonthMatch[2],
        now,
      );
    }

    // "DD/MM/YYYY" — DEVE vir antes de DD/MM para não capturar parcialmente datas com ano
    const fullDate = norm.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
    if (fullDate) {
      const y = parseInt(fullDate[3]);
      const m = parseInt(fullDate[2]) - 1;
      const d = parseInt(fullDate[1]);
      // Ignorar datas com ano muito no passado (ex: 12/01/1992 = data de nascimento, não agendamento)
      if (y < now.getFullYear() - 2) {
        return null;
      }
      const dt = new Date(y, m, d);
      return this.formatDate(dt);
    }

    // "DD/MM" sem "dia" prefixo
    const slashDate = norm.match(/\b(\d{1,2})\/(\d{1,2})\b/);
    if (slashDate) {
      return this.resolveDayMonth(parseInt(slashDate[1]), slashDate[2], now);
    }

    return null;
  }

  // ── Extração de período ──

  /** Saudações comuns que contêm palavras de período mas NÃO indicam preferência de horário */
  private static readonly GREETING_PATTERNS =
    /\b(?:boa|bom)\s+(?:tarde|noite|dia|manh[aã])\b/;

  private extractPeriod(norm: string): 'manha' | 'tarde' | 'noite' | null {
    // Ignorar saudações ("boa tarde", "boa noite", "bom dia")
    // Só considerar se houver algo mais indicando período além da saudação
    const withoutGreetings = norm.replace(
      DateParserService.GREETING_PATTERNS,
      '',
    );

    if (
      /\b(?:de\s+)?manh[aã]\b/.test(withoutGreetings) ||
      /\bpela\s+manh[aã]\b/.test(withoutGreetings)
    ) {
      return 'manha';
    }
    if (
      /\b(?:de\s+|[àa]\s+)?tarde\b/.test(withoutGreetings) ||
      /\bpela\s+tarde\b/.test(withoutGreetings) ||
      /\ba\s+tarde\b/.test(withoutGreetings)
    ) {
      return 'tarde';
    }
    if (
      /\b(?:de\s+|[àa]\s+)?noite\b/.test(withoutGreetings) ||
      /\bpela\s+noite\b/.test(withoutGreetings) ||
      /\ba\s+noite\b/.test(withoutGreetings)
    ) {
      return 'noite';
    }
    return null;
  }

  // ── Extração de horário ──

  private extractTime(norm: string): string | null {
    // "às 14h", "as 14h30", "14:00", "14h", "14 horas"
    let m = norm.match(/\b(?:[àa]s?\s+)?(\d{1,2})\s*(?:h|:)\s*(\d{2})?\b/);
    if (m) {
      const h = parseInt(m[1]);
      const min = m[2] ? parseInt(m[2]) : 0;
      if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      }
    }

    // "14 horas"
    m = norm.match(/\b(\d{1,2})\s+horas?\b/);
    if (m) {
      const h = parseInt(m[1]);
      if (h >= 0 && h <= 23) {
        return `${String(h).padStart(2, '0')}:00`;
      }
    }

    // "2 da tarde", "3 da manha", "8 da noite"
    m = norm.match(/\b(\d{1,2})\s+da\s+(manh[aã]|tarde|noite)\b/);
    if (m) {
      let h = parseInt(m[1]);
      const period = m[2];
      if (period.startsWith('tard') && h < 12) h += 12;
      if (period.startsWith('noit') && h < 12) h += 12;
      if (h >= 0 && h <= 23) {
        return `${String(h).padStart(2, '0')}:00`;
      }
    }

    // "meio dia" / "meio-dia"
    if (/\bmeio[- ]?dia\b/.test(norm)) {
      return '12:00';
    }

    return null;
  }

  // ── Helpers ──

  private resolveDayMonth(
    day: number,
    monthPart: string | undefined,
    now: Date,
  ): string {
    let month: number;
    let year = now.getFullYear();

    if (!monthPart) {
      // Apenas "dia DD" → usar mês atual, se já passou vai ao mês seguinte
      month = now.getMonth();
      const candidate = new Date(year, month, day);
      if (candidate < now) {
        month++;
        if (month > 11) {
          month = 0;
          year++;
        }
      }
    } else if (/^\d+$/.test(monthPart)) {
      month = parseInt(monthPart) - 1;
    } else {
      // Nome do mês
      const normMonth = monthPart
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      month = DateParserService.MONTHS[normMonth] ?? now.getMonth();
    }

    const dt = new Date(year, month, day);
    return this.formatDate(dt);
  }

  private getNextWeekday(
    now: Date,
    targetDay: number,
    forceNextWeek: boolean,
  ): Date {
    const currentDay = now.getDay();
    let diff = targetDay - currentDay;

    if (diff <= 0 || forceNextWeek) {
      diff += 7;
    }

    return this.addDays(now, diff);
  }

  private addDays(date: Date, days: number): Date {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  }

  private formatDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private getBrtNow(): Date {
    // Criar data no fuso BRT (UTC-3)
    const now = new Date();
    const utc = now.getTime() + now.getTimezoneOffset() * 60000;
    return new Date(utc - 3 * 3600000);
  }

  private normalizeForDate(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }
}
