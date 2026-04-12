import { Injectable } from '@nestjs/common';
import {
  CompiledWorkflowTemplate,
  WorkflowExecutionMode,
  WorkflowPhaseContext,
  WorkflowRuntimeSnapshot,
} from './workflow-engine.types';

@Injectable()
export class WorkflowNavigatorService {
  resolvePhaseContext(
    workflow: CompiledWorkflowTemplate | null,
    snapshot: WorkflowRuntimeSnapshot,
  ): WorkflowPhaseContext {
    if (!workflow) {
      return {
        workflow: null,
        currentStep: null,
        currentPhase: null,
      };
    }

    const currentStep = this.resolveCurrentStep(workflow, snapshot);
    const currentPhase = currentStep
      ? workflow.phases.find((phase) => phase.key === currentStep.phaseKey) ||
        null
      : null;

    return {
      workflow,
      currentStep,
      currentPhase,
    };
  }

  resolveCurrentStep(
    workflow: CompiledWorkflowTemplate,
    snapshot: WorkflowRuntimeSnapshot,
  ) {
    if (!workflow.steps.length) {
      return null;
    }

    const byKey = snapshot.currentStepKey
      ? workflow.steps.find((step) => step.key === snapshot.currentStepKey)
      : null;

    if (byKey) {
      return byKey;
    }

    const byOrder = workflow.steps.find(
      (step) => step.order === snapshot.currentStepOrder,
    );

    return byOrder || workflow.steps[0] || null;
  }

  resolveExecutionMode(
    step: {
      executionMode?: WorkflowExecutionMode;
      suggestedTools?: string[];
    } | null,
  ): WorkflowExecutionMode {
    if (!step) {
      return 'LLM';
    }

    if (step.executionMode) {
      return step.executionMode;
    }

    if (step.suggestedTools?.length) {
      return 'LLM';
    }

    return 'DETERMINISTIC';
  }

  shouldUseDeterministicTurn(
    step: {
      executionMode?: WorkflowExecutionMode;
      suggestedTools?: string[];
    } | null,
  ): boolean {
    const mode = this.resolveExecutionMode(step);
    return mode === 'DETERMINISTIC';
  }

  resolveLegacyPipelineState(phaseKey?: string | null): string {
    if (!phaseKey) {
      return 'GATHERING';
    }

    const normalized = String(phaseKey).toUpperCase();
    if (normalized.includes('BOOK')) {
      return 'BOOKING';
    }
    if (normalized.includes('PRESENT') || normalized.includes('OFFER')) {
      return 'PRESENTING';
    }
    if (normalized.includes('QUAL')) {
      return 'QUALIFYING';
    }

    return 'GATHERING';
  }
}
