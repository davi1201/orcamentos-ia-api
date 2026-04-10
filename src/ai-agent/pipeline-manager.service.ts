// src/ai-agent/pipeline-manager.service.ts
import { Injectable } from '@nestjs/common';
import { PipelineState } from '@prisma/client';
import { BusinessProfile } from './types/agent.types';
import { IntentType } from './machines/machine.interface';
import { extractFirstTimeAnswer } from './utils/first-time-answer.util';

@Injectable()
export class PipelineManagerService {
  /**
   * Valida que o pipelineState é compatível com o intent atual.
   * Non-sales intents (FAQ, MANAGE, ADMIN) operam sempre em GATHERING.
   * Retorna o stage corrigido se necessário.
   */
  validateStageForIntent(
    pipelineState: PipelineState | string | undefined,
    intent: IntentType,
  ): PipelineState {
    // Apenas NEW_SALES usa o pipeline completo
    if (intent === IntentType.NEW_SALES) {
      return (pipelineState as PipelineState) || PipelineState.GATHERING;
    }
    // Todos os outros intents devem operar em GATHERING
    return PipelineState.GATHERING;
  }

  /**
   * Avalia os dados concretos do cliente no banco de dados
   * e retorna em qual estágio do funil a conversa DEVE estar.
   * Agora respeita o pipeline ativo do BusinessProfile do tenant.
   */
  evaluate(
    aiConfig: any,
    client: any,
    currentState: any,
    currentStage: PipelineState,
    tenant?: any,
    profile?: BusinessProfile,
  ): PipelineState {
    if (!aiConfig) return currentStage;

    const activeStages = profile?.activePipelineStages;
    const answers = client?.answers || [];
    const isNewClient = !client || (client.totalVisits ?? 0) === 0;

    // ── 1. GATHERING (Coleta de Dados do Sistema) ──
    if (this.isStageActive(PipelineState.GATHERING, activeStages)) {
      if (aiConfig.collectName && !this.hasValidName(client)) {
        return PipelineState.GATHERING;
      }
      // CPF NÃO bloqueia pipeline — só é pedido em PRESENTING/BOOKING quando pacote + link
      if (aiConfig.collectEmail && !client?.email)
        return PipelineState.GATHERING;
      if (aiConfig.collectBirthDate && !client?.birthDate)
        return PipelineState.GATHERING;
    }

    // ── 2. QUALIFYING (Perguntas de Triagem) ──
    if (this.isStageActive(PipelineState.QUALIFYING, activeStages)) {
      if (aiConfig.askIfFirstTime && isNewClient) {
        const answeredFirstTime =
          answers.some((a: any) => a.questionId === 'system_first_time') ||
          extractFirstTimeAnswer(client?.notes) !== null;
        if (!answeredFirstTime) return PipelineState.QUALIFYING;
      }

      const questions = aiConfig.questions || [];
      const requiredQuestions = questions.filter((q: any) => q.isRequired);
      for (const reqQ of requiredQuestions) {
        const answered = answers.some((a: any) => a.questionId === reqQ.id);
        if (!answered) return PipelineState.QUALIFYING;
      }
    }

    // ── 3. EDUCATING ──
    // Eliminado como estágio bloqueante. A explicação do método é
    // incorporada como contexto opcional no PRESENTING, exibida
    // somente se o cliente perguntar sobre o procedimento.
    if (aiConfig.explainFirst && !currentState?.explainedMethod) {
      currentState.explainedMethod = true; // auto-advance
    }

    // ── 4. PRESENTING / BOOKING ──
    if (
      currentState?.selectedServiceIds &&
      currentState.selectedServiceIds.length > 0
    ) {
      return PipelineState.BOOKING;
    }

    return PipelineState.PRESENTING;
  }

  /**
   * Verifica se um estágio está ativo no pipeline do perfil de negócio.
   * Se não houver profile definido, todos os estágios estão ativos.
   */
  private isStageActive(
    stage: PipelineState,
    activeStages?: PipelineState[],
  ): boolean {
    if (!activeStages || activeStages.length === 0) return true;
    return activeStages.includes(stage);
  }

  public hasValidName(client: any): boolean {
    if (!client?.name) return false;
    const name = client.name.trim();
    const phone = client.phone || '';

    if (
      name === phone ||
      name.replace(/\D/g, '') === phone.replace(/\D/g, '')
    ) {
      return false;
    }

    const clean = name.replace(/[\u200B-\u200D\uFEFF\u2800\u3164]/g, '');

    if (
      clean.length < 2 ||
      /^\d+$/.test(clean) ||
      clean.toLowerCase().includes('unknown')
    ) {
      return false;
    }

    if (name.includes('WA Profile:')) {
      return false;
    }

    return true;
  }
}
