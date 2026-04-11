// src/ai-agent/types/agent.types.ts
import { PipelineState } from '@prisma/client';

export interface BusinessProfile {
  slug: string;
  /** Label do estabelecimento: "empresa", "escritorio" */
  establishmentLabel: string;
  /** Artigo: "a" (a empresa), "o" (o escritorio) */
  article: string;
  /** Label do profissional: "técnico", "profissional", "advogado" */
  professionalLabel: string;
  /** Label do serviço: "serviço", "procedimento", "consulta" */
  serviceLabel: string;
  /** Label do agendamento: "visita técnica", "consulta", "atendimento" */
  appointmentLabel: string;
  /** Tom padrão */
  defaultTone: string;
  /** Quais estágios do pipeline são relevantes para esse negócio */
  activePipelineStages: PipelineState[];
  /** Instruções adicionais no prompt para esse tipo de negócio */
  contextInstructions: string;
}

export interface TenantFullConfig {
  id: string;
  name: string;
  slug: string;
  aiName: string;
  whatsappNumberId?: string;
  whatsappPhoneNumber?: string;
  businessTypeId?: string;
  businessType?: {
    id: string;
    name: string;
    categoryId: string;
    category?: { id: string; name: string };
  };
  businessDescription?: string;
  newClientPolicy: 'OPEN' | 'EVALUATION_REQUIRED';
  address?: string;
  addressNumber?: string;
  addressComplement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  googleMapsUrl?: string;
  aiConfig: AiConfigFull;
}

export interface AiConfigFull {
  id: string;
  tone: string;
  welcomeMessage?: string;
  askIfFirstTime: boolean;
  explainFirst?: string;
  salesStrategy: string;
  allowPackages: boolean;
  collectName: boolean;
  collectCpf: boolean;
  collectEmail: boolean;
  collectBirthDate: boolean;
  collectAddress: boolean;
  questions: AiQuestionItem[];
}

export interface AiQuestionItem {
  id: string;
  text: string;
  type: 'OPEN' | 'CHOICE';
  options?: any;
  stage: PipelineState;
  order: number;
  isRequired: boolean;
}

export interface ClientWithAnswers {
  id: string;
  name: string;
  phone: string;
  cpfCnpj?: string | null;
  email?: string | null;
  birthDate?: Date | null;
  totalVisits: number;
  notes?: string | null;
  answers: { questionId: string; answer: string }[];
}

export interface SalesMachineState {
  pipelineState: PipelineState | string;
  step: string;
  greeted: boolean;
  qualifyingIntroSent?: boolean;
  explainedMethod?: boolean;
  selectedServiceIds?: string[];
  selectedProfessionalId?: string;
  selectedDate?: string;
  selectedPeriod?: string;
  selectedTime?: string;
  hasConfirmedSummary?: boolean;
  acceptedMandatoryService?: boolean;
  selectedPaymentMethodId?: string;
  selectedPaymentMethodName?: string;
  packageAccepted?: boolean;
  packagePaymentAsked?: boolean;
  collectedData?: any;
}

export interface GlobalConversationState {
  activeIntent: string;
  machinesState: Record<string, any>;
}

export interface ContentClassification {
  type: 'BLOCKED' | 'DEFLECT' | 'GREETING' | 'CONFIRMATION' | 'PASS';
  reason?: string;
  response?: string;
}
