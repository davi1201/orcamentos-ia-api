import { IntentType } from '../ai-agent/types/orchestrator.types';

export type WorkflowExecutionMode = 'DETERMINISTIC' | 'LLM' | 'HYBRID';

export interface CompiledWorkflowTransition {
  targetStepKey: string;
  conditionType: string;
  expectedValue?: string;
  priority: number;
}

export interface CompiledWorkflowStepOption {
  label: string;
  value: string;
  nextStepKey: string | null;
}

export interface CompiledWorkflowStep {
  key: string;
  title: string;
  question: string;
  order: number;
  answerType: string;
  isRequired: boolean;
  nextStepKey: string | null;
  transitions: CompiledWorkflowTransition[];
  inferredStage: string;
  suggestedTools: string[];
  options: CompiledWorkflowStepOption[];
  executionMode: WorkflowExecutionMode;
  phaseKey: string;
}

export interface CompiledWorkflowPhase {
  key: string;
  name: string;
  order: number;
  purposePrompt?: string | null;
  availableTools: string[];
  allowReturn: boolean;
  exitConditions?: Record<string, unknown> | null;
}

export interface CompiledWorkflowFieldDependency {
  dependsOnFieldKey: string;
  conditionType: string;
  expectedValue?: string;
}

export interface CompiledWorkflowField {
  key: string;
  label: string;
  answerType: string;
  isRequired: boolean;
  order: number;
  sourceStepKey: string | null;
  dependencies: CompiledWorkflowFieldDependency[];
}

export interface CompiledWorkflowTemplate {
  id: string;
  name: string;
  version: number;
  entryStepKey: string | null;
  entryPhaseKey: string | null;
  priority: number;
  triggerIntents: string[];
  triggerKeywords: string[];
  phases: CompiledWorkflowPhase[];
  steps: CompiledWorkflowStep[];
  fields: CompiledWorkflowField[];
}

export interface WorkflowSelectionInput {
  intent: IntentType;
  latestUserMessage: string;
  currentWorkflowId?: string | null;
  workflows: CompiledWorkflowTemplate[];
}

export interface WorkflowSelectionResult {
  workflow: CompiledWorkflowTemplate | null;
  reason: 'current' | 'intent-match' | 'keyword-match' | 'fallback' | 'none';
}

export interface WorkflowRuntimeSnapshot {
  templateId: string | null;
  currentStepKey: string | null;
  currentStepOrder: number;
  status: string;
}

export interface WorkflowPhaseContext {
  workflow: CompiledWorkflowTemplate | null;
  currentStep: CompiledWorkflowStep | null;
  currentPhase: CompiledWorkflowPhase | null;
}
