// src/ai-agent/prompt-sections/qualifying-prompt.ts
import { PromptBuildContext } from '../ai-prompt-builder.service';
import { extractFirstTimeAnswer } from '../utils/first-time-answer.util';
import { buildFirstTimeQuestion } from './prompt-helpers';

export function buildQualifyingState(ctx: PromptBuildContext): string {
  const { aiConfig, client } = ctx;
  const answers = client?.answers || [];
  const allQ: {
    id: string;
    text: string;
    answered: boolean;
    answer?: string;
  }[] = [];

  if (aiConfig.askIfFirstTime) {
    const answered =
      answers.some((a: any) => a.questionId === 'system_first_time') ||
      extractFirstTimeAnswer(client?.notes) !== null;
    allQ.push({
      id: 'system_first_time',
      text: buildFirstTimeQuestion(ctx.profile),
      answered,
    });
  }
  for (const q of aiConfig.questions || []) {
    const ans = answers.find((a: any) => a.questionId === q.id);
    allQ.push({
      id: q.id,
      text: q.text,
      answered: !!ans,
      answer: ans?.answer,
    });
  }

  const nextPending = allQ.find((q) => !q.answered);
  const lines = allQ.map((q, i) => {
    const status = q.answered
      ? `✅${q.answer ? ` ("${q.answer}")` : ''}`
      : q === nextPending
        ? '🔴 PERGUNTE AGORA'
        : '⏳';
    return `${i + 1}. "${q.text}" [${q.id}] ${status}`;
  });

  if (nextPending) {
    lines.push(
      '',
      `PRÓXIMA: "${nextPending.text}" (questionId: "${nextPending.id}")`,
      'Antes de perguntar: RELEIA histórico — se a resposta já foi mencionada, chame save_custom_answer DIRETAMENTE.',
    );
  }
  return lines.join('\n');
}

export function buildQualifyingFlow(): string {
  return [
    '1. Faça SOMENTE a pergunta 🔴. UMA por mensagem. Aguarde resposta.',
    '2. save_custom_answer(questionId EXATO, resposta real). UMA vez por turno.',
    'IMPLÍCITAS: Releia histórico antes de perguntar. Se encontrar resposta → salve diretamente.',
  ].join('\n');
}
