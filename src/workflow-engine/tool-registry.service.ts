import { Injectable } from '@nestjs/common';
import { IntentType } from '../ai-agent/types/orchestrator.types';

export type SalesStage =
  | 'GATHERING'
  | 'QUALIFYING'
  | 'EDUCATING'
  | 'PRESENTING'
  | 'BOOKING';

interface SalesStageToolOptions {
  aiConfig?: {
    collectCpf?: boolean;
    collectBirthDate?: boolean;
    hasCategories?: boolean;
  } | null;
  nameAlreadySaved?: boolean;
}

const STAGE_TOOL_BASE: Record<
  'GATHERING' | 'QUALIFYING' | 'PRESENTING' | 'BOOKING',
  string[]
> = {
  GATHERING: ['set_third_party', 'close_conversation'],
  QUALIFYING: [
    'update_client_name',
    'save_custom_answer',
    'get_screening_questions',
    'set_third_party',
    'close_conversation',
  ],
  PRESENTING: [
    'list_services',
    'list_service_categories',
    'list_professionals',
    'select_services',
    'list_service_packages',
    'get_client_recommendation',
    'get_client_active_packages',
    'update_client_cpf',
    'set_third_party',
    'close_conversation',
  ],
  BOOKING: [
    'list_services',
    'list_service_categories',
    'get_available_slots',
    'select_services',
    'list_service_packages',
    'get_client_recommendation',
    'get_client_active_packages',
    'select_payment_method',
    'update_client_cpf',
    'set_third_party',
    'register_urgent_queue',
    'register_complaint',
    'get_client_appointments',
    'close_conversation',
  ],
};

function normalizeStage(
  stage: string,
): 'GATHERING' | 'QUALIFYING' | 'PRESENTING' | 'BOOKING' {
  const upper = (stage || 'GATHERING').toUpperCase();
  if (upper === 'EDUCATING') return 'PRESENTING';
  if (
    upper === 'GATHERING' ||
    upper === 'QUALIFYING' ||
    upper === 'PRESENTING' ||
    upper === 'BOOKING'
  ) {
    return upper;
  }
  return 'GATHERING';
}

export function resolveSalesStageToolNames(
  stageInput: string,
  options: SalesStageToolOptions = {},
): string[] {
  const stage = normalizeStage(stageInput);
  const aiConfig = options.aiConfig || {};

  if (stage === 'GATHERING') {
    const tools = [...STAGE_TOOL_BASE.GATHERING];
    if (!options.nameAlreadySaved) {
      tools.unshift('update_client_name');
    }
    if (aiConfig.collectCpf) {
      tools.push('update_client_cpf');
    }
    if (aiConfig.collectBirthDate) {
      tools.push('update_client_birth_date');
    }
    return tools;
  }

  if (stage === 'QUALIFYING') {
    return [...STAGE_TOOL_BASE.QUALIFYING];
  }

  if (stage === 'PRESENTING') {
    return [...STAGE_TOOL_BASE.PRESENTING];
  }

  return [...STAGE_TOOL_BASE.BOOKING];
}

@Injectable()
export class ToolRegistryService {
  private readonly baseTools = [
    'quote_get_workflow_status',
    'quote_answer_step',
    'quote_reset_workflow',
    'request_human',
    'close_conversation',
  ];

  getToolsForStage(
    stageInput: string,
    options: SalesStageToolOptions = {},
  ): string[] {
    return resolveSalesStageToolNames(stageInput, options);
  }

  getIntentBaselineTools(intent: IntentType): string[] {
    switch (intent) {
      case IntentType.NEW_SALES:
        return [
          ...resolveSalesStageToolNames('BOOKING'),
          'get_business_hours',
          'get_tenant_faq_info',
          'request_human',
          'close_conversation',
        ];
      case IntentType.MANAGE_APPOINTMENT:
        return [
          'cancel_appointment',
          'get_client_appointments',
          'get_business_hours',
          'get_tenant_faq_info',
          'request_human',
          'close_conversation',
        ];
      case IntentType.FAQ_SUPPORT:
        return [
          'get_business_hours',
          'get_tenant_faq_info',
          'request_human',
          'close_conversation',
        ];
      case IntentType.ADMIN_COMMAND:
        return ['request_human', 'close_conversation'];
      default:
        return ['request_human', 'close_conversation'];
    }
  }

  composeWorkflowAllowedTools(params: {
    intent: IntentType;
    phaseTools?: string[];
    stepTools?: string[];
  }): string[] {
    const intentTools = this.getIntentBaselineTools(params.intent);
    const phaseTools = params.phaseTools || [];
    const stepTools = params.stepTools || [];

    return Array.from(
      new Set([...this.baseTools, ...intentTools, ...phaseTools, ...stepTools]),
    );
  }
}
