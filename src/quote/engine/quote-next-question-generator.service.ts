import { Injectable } from '@nestjs/common';
import { QuoteStepInfo, QuoteWorkflowField } from './quote-engine.types';

@Injectable()
export class QuoteNextQuestionGeneratorService {
  generate(
    nextField: QuoteWorkflowField | null,
    step?: QuoteStepInfo | null,
  ): {
    question: string | null;
    suggestedOptions: Array<{ label: string; value: string }>;
  } {
    if (!nextField) {
      return {
        question: null,
        suggestedOptions: [],
      };
    }

    if (step?.question) {
      return {
        question: step.question,
        suggestedOptions: step.options.map((option) => ({
          label: option.label,
          value: option.value,
        })),
      };
    }

    if (nextField.answerType === 'BOOLEAN') {
      return {
        question: `Voce confirma ${nextField.label.toLowerCase()}?`,
        suggestedOptions: [
          { label: 'Sim', value: 'sim' },
          { label: 'Nao', value: 'nao' },
        ],
      };
    }

    return {
      question: `Me informe ${nextField.label.toLowerCase()}.`,
      suggestedOptions: [],
    };
  }
}
