import type { LlmMessage } from '../llm';

export enum IntentType {
  NEW_SALES = 'NEW_SALES',
  MANAGE_APPOINTMENT = 'MANAGE_APPOINTMENT',
  FAQ_SUPPORT = 'FAQ_SUPPORT',
  ADMIN_COMMAND = 'ADMIN_COMMAND',
}

export interface MachineContext {
  tenantId: string;
  clientPhone: string;
  clientData: any;
  tenantConfig: any;
  hasUpcoming: boolean;
  history: LlmMessage[];
  state: any;
  isSimulation?: boolean;
  professionalId?: string;
}

export interface LlmUsageAccumulator {
  promptTokens: number;
  completionTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
  llmCalls: number;
}

export interface MachineResponse {
  finalResponse: string;
  updatedState: any;
  toolCallsMade: string[];
  usage?: LlmUsageAccumulator;
}
