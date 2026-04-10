// src/ai-agent/contracts/sales-stage-tools.contract.ts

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

function normalizeStage(stage: string): SalesStage {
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

export function getSalesStageToolNames(
  stageInput: string,
  options: SalesStageToolOptions = {},
): string[] {
  const stage = normalizeStage(stageInput);
  const aiConfig = options.aiConfig || {};

  if (stage === 'GATHERING') {
    const tools: string[] = [];
    if (!options.nameAlreadySaved) tools.push('update_client_name');
    if (aiConfig.collectCpf) tools.push('update_client_cpf');
    if (aiConfig.collectBirthDate) tools.push('update_client_birth_date');
    tools.push('set_third_party', 'close_conversation');
    return tools;
  }

  if (stage === 'QUALIFYING') {
    return [
      'update_client_name',
      'save_custom_answer',
      'get_screening_questions',
      'set_third_party',
      'close_conversation',
    ];
  }

  if (stage === 'PRESENTING') {
    const tools: string[] = [
      'list_services',
      'list_service_categories',
      'list_professionals',
      'select_services',
      'list_service_packages',
      'get_client_recommendation',
      'get_client_active_packages',
      'check_subscription_balance',
      'buy_package',
      'update_client_cpf',
      'set_third_party',
      'close_conversation',
    ];
    return tools;
  }

  const bookingTools: string[] = [
    'list_services',
    'list_service_categories',
    'list_professionals',
    'get_available_slots',
    'create_appointment',
    'select_services',
    'list_service_packages',
    'get_client_recommendation',
    'get_client_active_packages',
    'check_subscription_balance',
    'buy_package',
    'select_payment_method',
    'update_client_cpf',
    'set_third_party',
    'register_urgent_queue',
    'register_complaint',
    'get_client_appointments',
    'close_conversation',
  ];

  return bookingTools;
}
