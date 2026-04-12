import { Injectable } from '@nestjs/common';
import {
  QuoteExtractedFieldValue,
  QuoteStepInfo,
  QuoteWorkflowField,
} from './quote-engine.types';

@Injectable()
export class QuoteFieldExtractorService {
  extractFromMessage(
    message: string,
    fields: QuoteWorkflowField[],
    stepMap: Map<string, QuoteStepInfo>,
  ): QuoteExtractedFieldValue[] {
    const trimmedMessage = String(message || '').trim();
    if (!trimmedMessage) {
      return [];
    }

    const extracted: QuoteExtractedFieldValue[] = [];
    for (const field of fields) {
      const step = field.sourceStepKey
        ? stepMap.get(field.sourceStepKey)
        : null;
      const fromChoice = this.matchChoiceValue(trimmedMessage, step);
      if (fromChoice) {
        extracted.push({
          fieldKey: field.key,
          rawValue: fromChoice.rawValue,
          normalizedValue: fromChoice.normalizedValue,
          confidence: fromChoice.confidence,
        });
        continue;
      }

      const fromPattern = this.matchPatternByField(field, trimmedMessage);
      if (fromPattern) {
        extracted.push(fromPattern);
      }
    }

    return this.dedupeByFieldKey(extracted);
  }

  private matchChoiceValue(
    message: string,
    step?: QuoteStepInfo | null,
  ): {
    rawValue: string;
    normalizedValue: string;
    confidence: number;
  } | null {
    if (!step || !Array.isArray(step.options) || step.options.length === 0) {
      return null;
    }

    const normalizedMessage = this.normalize(message);
    if (!normalizedMessage) {
      return null;
    }

    let bestMatch: { value: string; confidence: number } | null = null;
    for (const option of step.options) {
      const normalizedLabel = this.normalize(option.label);
      const normalizedValue = this.normalize(option.value);
      const exactMatch =
        normalizedMessage === normalizedLabel ||
        normalizedMessage === normalizedValue;
      const containsMatch =
        normalizedLabel && normalizedMessage.includes(normalizedLabel);

      if (exactMatch) {
        return {
          rawValue: option.value,
          normalizedValue: option.value,
          confidence: 0.95,
        };
      }

      if (containsMatch) {
        const confidence = 0.85;
        if (!bestMatch || confidence > bestMatch.confidence) {
          bestMatch = { value: option.value, confidence };
        }
      }
    }

    if (!bestMatch) {
      return null;
    }

    return {
      rawValue: bestMatch.value,
      normalizedValue: bestMatch.value,
      confidence: bestMatch.confidence,
    };
  }

  private matchPatternByField(
    field: QuoteWorkflowField,
    message: string,
  ): QuoteExtractedFieldValue | null {
    const normalizedFieldLabel = this.normalize(`${field.key} ${field.label}`);

    if (field.answerType === 'BOOLEAN') {
      const normalizedMessage = this.normalize(message);
      if (['sim', 's', 'yes', 'y', 'true', '1'].includes(normalizedMessage)) {
        return {
          fieldKey: field.key,
          rawValue: 'sim',
          normalizedValue: true,
          confidence: 0.9,
        };
      }
      if (['nao', 'n', 'no', 'false', '0'].includes(normalizedMessage)) {
        return {
          fieldKey: field.key,
          rawValue: 'nao',
          normalizedValue: false,
          confidence: 0.9,
        };
      }
      return null;
    }

    if (field.answerType === 'NUMBER') {
      const numberMatch = message.match(/-?\d+(?:[\.,]\d+)?/);
      if (!numberMatch) {
        return null;
      }

      const parsed = Number(numberMatch[0].replace(',', '.'));
      if (!Number.isFinite(parsed)) {
        return null;
      }

      return {
        fieldKey: field.key,
        rawValue: numberMatch[0],
        normalizedValue: parsed,
        confidence: 0.85,
      };
    }

    const isNameField = /\bnome\b/.test(normalizedFieldLabel);
    if (isNameField) {
      const cleaned = message
        .replace(/^(meu nome (e|eh)|nome[:\s]*)/i, '')
        .trim();
      if (cleaned.length >= 2) {
        return {
          fieldKey: field.key,
          rawValue: cleaned,
          normalizedValue: cleaned,
          confidence: 0.8,
        };
      }
    }

    const isCpfField = /\bcpf\b/.test(normalizedFieldLabel);
    if (isCpfField) {
      const cpf = message.replace(/\D/g, '');
      if (cpf.length === 11) {
        return {
          fieldKey: field.key,
          rawValue: cpf,
          normalizedValue: cpf,
          confidence: 0.9,
        };
      }
    }

    const isEmailField = /\bemail\b/.test(normalizedFieldLabel);
    if (isEmailField) {
      const emailMatch = message.match(
        /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
      );
      if (emailMatch) {
        return {
          fieldKey: field.key,
          rawValue: emailMatch[0],
          normalizedValue: emailMatch[0].toLowerCase(),
          confidence: 0.92,
        };
      }
    }

    if (field.answerType === 'TEXT') {
      const cleaned = String(message || '').trim();
      if (cleaned.length < 2) {
        return null;
      }

      return {
        fieldKey: field.key,
        rawValue: cleaned,
        normalizedValue: cleaned,
        confidence: 0.55,
      };
    }

    return null;
  }

  private dedupeByFieldKey(
    values: QuoteExtractedFieldValue[],
  ): QuoteExtractedFieldValue[] {
    const bestByKey = new Map<string, QuoteExtractedFieldValue>();
    for (const value of values) {
      const existing = bestByKey.get(value.fieldKey);
      if (!existing || value.confidence > existing.confidence) {
        bestByKey.set(value.fieldKey, value);
      }
    }

    return Array.from(bestByKey.values());
  }

  private normalize(value: string): string {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
}
