import { Injectable } from '@nestjs/common';
import {
  QuoteMissingFieldResult,
  QuoteWorkflowField,
  QuoteWorkflowFieldDependency,
} from './quote-engine.types';

@Injectable()
export class QuoteMissingFieldResolverService {
  resolve(
    fields: QuoteWorkflowField[],
    collectedAnswers: Record<string, unknown>,
    options?: {
      quoteStatus?: string | null;
    },
  ): QuoteMissingFieldResult {
    const orderedFields = [...fields].sort((a, b) => a.order - b.order);
    const blockedFields: QuoteWorkflowField[] = [];
    const missingFields = orderedFields.filter((field) => {
      if (!field.isRequired) {
        return false;
      }

      const isActive = this.isFieldActive(field, collectedAnswers);
      if (!isActive) {
        return false;
      }

      const value = collectedAnswers[field.key];
      if (this.hasAnswer(value)) {
        return false;
      }

      if (
        this.requiresApprovedQuote(field) &&
        !this.canCollectSensitiveField(options?.quoteStatus)
      ) {
        blockedFields.push(field);
        return false;
      }

      return true;
    });

    return {
      missingFields,
      blockedFields,
      nextField: missingFields[0] || null,
    };
  }

  isFieldActive(
    field: QuoteWorkflowField,
    collectedAnswers: Record<string, unknown>,
  ): boolean {
    if (!field.dependencies || field.dependencies.length === 0) {
      return true;
    }

    return field.dependencies.every((dependency) =>
      this.matchesDependency(dependency, collectedAnswers),
    );
  }

  private matchesDependency(
    dependency: QuoteWorkflowFieldDependency,
    collectedAnswers: Record<string, unknown>,
  ): boolean {
    const answer = collectedAnswers[dependency.dependsOnFieldKey];
    const normalizedAnswer = this.normalize(answer);
    const expected = this.normalize(dependency.expectedValue);

    if (dependency.conditionType === 'FIELD_FILLED') {
      return this.hasAnswer(answer);
    }

    if (dependency.conditionType === 'FIELD_EMPTY') {
      return !this.hasAnswer(answer);
    }

    if (dependency.conditionType === 'FIELD_EQUALS') {
      return normalizedAnswer.length > 0 && normalizedAnswer === expected;
    }

    if (dependency.conditionType === 'FIELD_NOT_EQUALS') {
      if (!this.hasAnswer(answer)) {
        return false;
      }
      return normalizedAnswer !== expected;
    }

    return true;
  }

  private hasAnswer(value: unknown): boolean {
    if (value === null || value === undefined) {
      return false;
    }

    if (typeof value === 'string') {
      return value.trim().length > 0;
    }

    if (Array.isArray(value)) {
      return value.length > 0;
    }

    return true;
  }

  private normalize(value: unknown): string {
    if (value === null || value === undefined) {
      return '';
    }

    return String(value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private canCollectSensitiveField(quoteStatus?: string | null): boolean {
    return (
      String(quoteStatus || '')
        .trim()
        .toUpperCase() === 'APPROVED'
    );
  }

  private requiresApprovedQuote(field: QuoteWorkflowField): boolean {
    const config =
      field.config &&
      typeof field.config === 'object' &&
      !Array.isArray(field.config)
        ? (field.config as Record<string, unknown>)
        : {};

    const explicitStatus = String(
      config.collectAfterQuoteStatus || config.requiresQuoteStatus || '',
    )
      .trim()
      .toUpperCase();

    if (explicitStatus === 'APPROVED') {
      return true;
    }

    if (config.requiresApproval === true || config.isSensitive === true) {
      return true;
    }

    const normalizedText = this.normalize(
      [field.key, field.label, field.sourceStepKey].filter(Boolean).join(' '),
    );

    if (!normalizedText) {
      return false;
    }

    const addressSignal =
      /(enderec|logradouro|rua|bairro|cidade|cep|numero|complemento|local instal|instalacao local)/.test(
        normalizedText,
      );
    const paymentSignal =
      /(pagament|forma pagamento|pix|cartao|credito|debito|dinheiro)/.test(
        normalizedText,
      );

    return addressSignal || paymentSignal;
  }
}
