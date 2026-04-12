import { QuoteAnswerType } from '@prisma/client';

export type QuoteWorkflowFieldDependency = {
  dependsOnFieldKey: string;
  conditionType:
    | 'FIELD_EQUALS'
    | 'FIELD_NOT_EQUALS'
    | 'FIELD_FILLED'
    | 'FIELD_EMPTY';
  expectedValue?: string;
};

export type QuoteWorkflowField = {
  id?: string;
  key: string;
  label: string;
  answerType: QuoteAnswerType;
  isRequired: boolean;
  order: number;
  sourceStepKey?: string | null;
  config?: Record<string, unknown>;
  dependencies: QuoteWorkflowFieldDependency[];
};

export type QuoteStepOption = {
  label: string;
  value: string;
};

export type QuoteStepInfo = {
  key: string;
  question: string;
  order: number;
  answerType: QuoteAnswerType;
  options: QuoteStepOption[];
};

export type QuoteExtractedFieldValue = {
  fieldKey: string;
  rawValue: string;
  normalizedValue?: unknown;
  confidence: number;
};

export type QuoteMissingFieldResult = {
  missingFields: QuoteWorkflowField[];
  blockedFields: QuoteWorkflowField[];
  nextField: QuoteWorkflowField | null;
};

export type QuoteValidationResult = {
  isValid: boolean;
  normalizedValue: unknown;
  error?: string;
};
