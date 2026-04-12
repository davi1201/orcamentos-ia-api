import { Injectable } from '@nestjs/common';
import {
  QuoteStepOption,
  QuoteValidationResult,
  QuoteWorkflowField,
} from './quote-engine.types';

@Injectable()
export class QuoteAnswerValidatorService {
  validate(
    field: QuoteWorkflowField,
    rawValue: string,
    stepOptions: QuoteStepOption[] = [],
  ): QuoteValidationResult {
    const value = String(rawValue || '').trim();
    if (!value) {
      return {
        isValid: false,
        normalizedValue: null,
        error: 'Resposta vazia para campo obrigatorio.',
      };
    }

    if (field.answerType === 'NUMBER') {
      const parsed = Number(value.replace(',', '.'));
      if (!Number.isFinite(parsed)) {
        return {
          isValid: false,
          normalizedValue: null,
          error: 'Valor numerico invalido.',
        };
      }

      return {
        isValid: true,
        normalizedValue: parsed,
      };
    }

    if (field.answerType === 'BOOLEAN') {
      const normalized = this.normalize(value);
      if (['sim', 's', 'yes', 'y', 'true', '1'].includes(normalized)) {
        return { isValid: true, normalizedValue: true };
      }
      if (['nao', 'n', 'no', 'false', '0'].includes(normalized)) {
        return { isValid: true, normalizedValue: false };
      }

      return {
        isValid: false,
        normalizedValue: null,
        error: 'Resposta booleana invalida. Use sim ou nao.',
      };
    }

    if (
      (field.answerType === 'CHOICE' || field.answerType === 'MULTI_CHOICE') &&
      stepOptions.length > 0
    ) {
      const matchedOption = this.matchOption(stepOptions, value);
      if (!matchedOption) {
        return {
          isValid: false,
          normalizedValue: null,
          error: 'Opcao invalida para este campo.',
        };
      }

      return {
        isValid: true,
        normalizedValue: matchedOption.value,
      };
    }

    return {
      isValid: true,
      normalizedValue: value,
    };
  }

  private matchOption(
    options: QuoteStepOption[],
    answer: string,
  ): QuoteStepOption | null {
    const normalizedAnswer = this.normalize(answer);
    for (const option of options) {
      const normalizedLabel = this.normalize(option.label);
      const normalizedValue = this.normalize(option.value);
      if (
        normalizedAnswer === normalizedLabel ||
        normalizedAnswer === normalizedValue ||
        (normalizedLabel && normalizedAnswer.includes(normalizedLabel))
      ) {
        return option;
      }
    }

    return null;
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
