// src/mastra/tools.ts
// Bridge pattern: Mastra tool definitions that delegate execution to existing AiToolExecutorService
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import type { AiToolExecutorService } from '../ai-agent/ai-tool-executor.service';

// ─── Bridge ─────────────────────────────────────────────────────────────────

export type BridgeFn = (
  toolName: string,
  input: Record<string, unknown>,
) => Promise<Record<string, unknown>>;

export function createBridge(
  toolExecutor: AiToolExecutorService,
  tenantId: string,
  clientPhone: string,
): BridgeFn {
  return async (toolName, input) => {
    const raw = await toolExecutor.execute(
      tenantId,
      clientPhone,
      toolName,
      input,
    );
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return { raw };
    }
  };
}

/** Shorthand: creates a bridged Mastra tool that delegates to AiToolExecutorService */
function bt(
  id: string,
  description: string,
  inputSchema: z.ZodType,
  bridge: BridgeFn,
) {
  return createTool({
    id,
    description,
    inputSchema,
    execute: async (input: any) => bridge(id, input),
  });
}

// ─── Sales Tools ────────────────────────────────────────────────────────────

export function createSalesTools(bridge: BridgeFn) {
  return {
    save_custom_answer: bt(
      'save_custom_answer',
      'Salva a resposta do cliente para uma pergunta de triagem. Use o questionId EXATO que aparece no prompt (ex: UUID ou "system_first_time").',
      z.object({
        questionId: z
          .string()
          .describe(
            'UUID real da pergunta conforme aparece no estado do prompt. Nunca invente IDs.',
          ),
        answer: z.string().describe('Texto da resposta do cliente.'),
      }),
      bridge,
    ),

    select_services: bt(
      'select_services',
      'Registra os serviços escolhidos pelo cliente. Use os UUIDs reais dos serviços retornados por list_services.',
      z.object({
        serviceIds: z
          .array(z.string())
          .describe('Array de UUIDs dos serviços escolhidos.'),
      }),
      bridge,
    ),

    get_available_slots: bt(
      'get_available_slots',
      'Busca horários disponíveis para agendamento (já respeita agenda, bloqueios e pausas do profissional). SEMPRE chame esta ferramenta antes de sugerir horários — nunca invente horários.',
      z.object({
        serviceId: z.string().describe('UUID do serviço.'),
        date: z.string().describe('Data no formato AAAA-MM-DD.'),
        professionalId: z
          .string()
          .optional()
          .describe('UUID do profissional (opcional).'),
        period: z
          .enum(['manha', 'tarde', 'noite'])
          .optional()
          .describe('Filtro de período (opcional).'),
        time: z
          .string()
          .optional()
          .describe(
            'Horário desejado no formato HH:mm (opcional, usado para priorizar opções próximas).',
          ),
      }),
      bridge,
    ),

    create_appointment: bt(
      'create_appointment',
      'Efetiva a criação de um agendamento. Só chame após o cliente confirmar o resumo.',
      z.object({
        serviceIds: z
          .array(z.string())
          .describe('Array de UUIDs dos serviços.'),
        professionalId: z
          .string()
          .optional()
          .describe(
            'UUID do profissional (opcional; se omitido, o agendamento pode ficar pendente de atribuicao).',
          ),
        datetime: z
          .string()
          .describe('Data/hora ISO 8601 (ex: 2026-03-25T10:00:00-03:00).'),
        attendeeName: z
          .string()
          .optional()
          .describe(
            'Nome da pessoa atendida (quando agendamento para terceiro).',
          ),
        attendeePhone: z
          .string()
          .optional()
          .describe(
            'Telefone da pessoa atendida (quando agendamento para terceiro).',
          ),
        paymentMethodId: z
          .string()
          .optional()
          .describe('UUID da forma de pagamento escolhida.'),
      }),
      bridge,
    ),

    set_third_party: bt(
      'set_third_party',
      'Use SOMENTE quando o cliente EXPLICITAMENTE disser que o agendamento é para OUTRA PESSOA. NUNCA use se o cliente está agendando para si mesmo.',
      z.object({
        attendeeName: z.string().describe('Nome da pessoa que será atendida.'),
        attendeePhone: z
          .string()
          .optional()
          .describe('Telefone da pessoa que será atendida (opcional).'),
      }),
      bridge,
    ),

    update_client_name: bt(
      'update_client_name',
      'Atualiza o nome do cliente no sistema. Use quando o cliente informar seu nome.',
      z.object({
        name: z.string().describe('Nome completo ou primeiro nome do cliente.'),
      }),
      bridge,
    ),

    update_client_cpf: bt(
      'update_client_cpf',
      'Atualiza o CPF do cliente no sistema.',
      z.object({
        cpf: z.string().describe('Apenas os 11 dígitos numéricos do CPF.'),
      }),
      bridge,
    ),

    update_client_birth_date: bt(
      'update_client_birth_date',
      'Atualiza a data de nascimento do cliente no sistema.',
      z.object({
        birthDate: z
          .string()
          .describe(
            'Data de nascimento no formato YYYY-MM-DD (ex: 1990-05-15).',
          ),
      }),
      bridge,
    ),

    get_screening_questions: bt(
      'get_screening_questions',
      'Consulta quais perguntas de triagem estão pendentes para o cliente.',
      z.object({}),
      bridge,
    ),

    list_services: bt(
      'list_services',
      'Lista serviços disponíveis com preços e durações. Retorna somente serviços que possuem pelo menos um profissional elegível.',
      z.object({
        professionalId: z
          .string()
          .optional()
          .describe('UUID do profissional para filtrar (opcional).'),
        categoryId: z
          .string()
          .optional()
          .describe(
            'UUID da categoria escolhida. Use "__uncategorized__" para serviços sem categoria.',
          ),
        searchTerm: z
          .string()
          .optional()
          .describe('Termo para buscar serviço por nome (opcional).'),
      }),
      bridge,
    ),

    list_professionals: bt(
      'list_professionals',
      'Lista profissionais elegíveis para atendimento (ativos, com serviços vinculados e horário configurado).',
      z.object({
        serviceId: z
          .string()
          .optional()
          .describe('UUID de serviço para filtrar profissionais (opcional).'),
        serviceIds: z
          .array(z.string())
          .optional()
          .describe('Lista de UUIDs de serviços para filtrar (opcional).'),
      }),
      bridge,
    ),

    list_service_categories: bt(
      'list_service_categories',
      'Lista as categorias de serviços disponíveis.',
      z.object({}),
      bridge,
    ),

    list_service_packages: bt(
      'list_service_packages',
      'Lista pacotes de serviços disponíveis com preços.',
      z.object({
        serviceId: z
          .string()
          .optional()
          .describe('UUID do serviço para filtrar pacotes que o incluam.'),
      }),
      bridge,
    ),

    buy_package: bt(
      'buy_package',
      'Inicia a compra de um pacote para o cliente. Gera link de pagamento. Requer CPF cadastrado.',
      z.object({
        packageId: z
          .string()
          .describe(
            'UUID do PACOTE (campo packageId retornado por list_service_packages). NÃO use serviceId.',
          ),
      }),
      bridge,
    ),

    select_payment_method: bt(
      'select_payment_method',
      'Registra a forma de pagamento escolhida pelo cliente.',
      z.object({
        methodId: z.string().describe('UUID da forma de pagamento escolhida.'),
      }),
      bridge,
    ),

    get_client_recommendation: bt(
      'get_client_recommendation',
      'Busca recomendação de serviço ativa para o cliente.',
      z.object({}),
      bridge,
    ),

    get_client_active_packages: bt(
      'get_client_active_packages',
      'Verifica se o cliente possui pacotes ativos com sessões disponíveis.',
      z.object({}),
      bridge,
    ),

    check_subscription_balance: bt(
      'check_subscription_balance',
      'Verifica se o cliente possui assinatura ativa e retorna o saldo de sessões do mês atual por serviço.',
      z.object({}),
      bridge,
    ),

    register_urgent_queue: bt(
      'register_urgent_queue',
      'Registra o cliente na fila de urgência quando não há horários disponíveis para hoje.',
      z.object({
        serviceId: z.string().describe('UUID do serviço desejado.'),
        reason: z
          .string()
          .describe('Motivo da urgência informado pelo cliente.'),
      }),
      bridge,
    ),

    register_complaint: bt(
      'register_complaint',
      'Registra uma reclamação do cliente quando expressar insatisfação ou feedback negativo.',
      z.object({
        category: z
          .enum([
            'atendimento',
            'atraso',
            'preco',
            'profissional',
            'estrutura',
            'comunicacao',
            'outros',
          ])
          .describe('Categoria da reclamação.'),
        description: z.string().describe('Descrição detalhada da reclamação.'),
      }),
      bridge,
    ),
  };
}

// ─── Management Tools ───────────────────────────────────────────────────────

export function createManagementTools(bridge: BridgeFn) {
  return {
    cancel_appointment: bt(
      'cancel_appointment',
      'Cancela um agendamento existente pelo ID.',
      z.object({
        appointmentId: z.string().describe('UUID do agendamento a cancelar.'),
        reason: z.string().optional().describe('Motivo do cancelamento.'),
      }),
      bridge,
    ),

    update_appointment: bt(
      'update_appointment',
      'Altera data/hora de um agendamento existente.',
      z.object({
        appointmentId: z.string().describe('UUID do agendamento.'),
        newDatetime: z.string().describe('Nova data/hora ISO 8601.'),
      }),
      bridge,
    ),

    update_appointment_services: bt(
      'update_appointment_services',
      'Adiciona ou remove serviços de um agendamento existente.',
      z.object({
        appointmentId: z.string().describe('UUID do agendamento a modificar.'),
        serviceIds: z
          .array(z.string())
          .describe(
            'Lista COMPLETA de UUIDs dos serviços que o agendamento deve ter.',
          ),
      }),
      bridge,
    ),

    confirm_appointment: bt(
      'confirm_appointment',
      'Confirma um agendamento existente (muda status de SCHEDULED para CONFIRMED).',
      z.object({
        appointmentId: z.string().describe('UUID do agendamento a confirmar.'),
      }),
      bridge,
    ),

    get_client_appointments: bt(
      'get_client_appointments',
      'Busca os agendamentos do cliente. Retorna agendamentos futuros com código, serviço, profissional, data e status.',
      z.object({
        status: z
          .string()
          .optional()
          .describe('"upcoming" (futuros, padrão) ou "all" (todos).'),
      }),
      bridge,
    ),
  };
}

// ─── FAQ Tools ──────────────────────────────────────────────────────────────

export function createFaqTools(bridge: BridgeFn) {
  return {
    get_business_hours: bt(
      'get_business_hours',
      'Consulta horários de funcionamento do estabelecimento.',
      z.object({}),
      bridge,
    ),

    get_tenant_faq_info: bt(
      'get_tenant_faq_info',
      'Consulta informações do estabelecimento: formas de pagamento, método de trabalho, descontos, convênios e informações gerais.',
      z.object({
        category: z
          .enum([
            'PAYMENT_METHODS',
            'WORK_METHOD',
            'DISCOUNTS',
            'INSURANCE',
            'GENERAL',
          ])
          .optional()
          .describe('Categoria para filtrar. Se omitida, retorna todas.'),
      }),
      bridge,
    ),
  };
}

// ─── Admin Tools ────────────────────────────────────────────────────────────

export function createAdminTools(bridge: BridgeFn) {
  return {
    admin_list_appointments: bt(
      'admin_list_appointments',
      'Lista agendamentos do profissional. Padrão: futuros.',
      z.object({
        status: z.string().optional().describe('"upcoming" (padrão) ou "all".'),
        date: z.string().optional().describe('Filtrar por data (YYYY-MM-DD).'),
      }),
      bridge,
    ),

    admin_cancel_appointment: bt(
      'admin_cancel_appointment',
      'Cancela um agendamento do profissional. Cliente será notificado via WhatsApp.',
      z.object({
        appointmentId: z.string().describe('ID do agendamento a cancelar.'),
        reason: z.string().describe('Motivo do cancelamento (OBRIGATÓRIO).'),
      }),
      bridge,
    ),

    admin_reschedule_appointment: bt(
      'admin_reschedule_appointment',
      'Reagenda um agendamento do profissional para novo horário.',
      z.object({
        appointmentId: z.string().describe('ID do agendamento a reagendar.'),
        newDatetime: z.string().describe('Novo horário em ISO 8601.'),
      }),
      bridge,
    ),

    admin_block_schedule: bt(
      'admin_block_schedule',
      'Bloqueia um período na agenda do profissional.',
      z.object({
        startAt: z.string().describe('Início do bloqueio em ISO 8601.'),
        endAt: z.string().describe('Fim do bloqueio em ISO 8601.'),
        reason: z
          .string()
          .optional()
          .describe('Motivo do bloqueio (ex: "Reunião", "Folga").'),
      }),
      bridge,
    ),

    admin_list_schedule_blocks: bt(
      'admin_list_schedule_blocks',
      'Lista os bloqueios de agenda do profissional.',
      z.object({
        startDate: z
          .string()
          .optional()
          .describe('Data inicial YYYY-MM-DD. Padrão: hoje.'),
        endDate: z
          .string()
          .optional()
          .describe('Data final YYYY-MM-DD. Padrão: 30 dias.'),
      }),
      bridge,
    ),

    admin_remove_schedule_block: bt(
      'admin_remove_schedule_block',
      'Remove um bloqueio de agenda do profissional.',
      z.object({
        blockId: z.string().describe('ID do bloqueio a remover.'),
      }),
      bridge,
    ),
  };
}

// ─── Shared Tools ───────────────────────────────────────────────────────────

export function createSharedTools(bridge: BridgeFn) {
  return {
    request_human: bt(
      'request_human',
      'Transfere o atendimento para um atendente humano. Use quando o cliente pedir explicitamente.',
      z.object({
        reason: z
          .string()
          .describe('Motivo pelo qual o cliente deseja falar com um humano.'),
      }),
      bridge,
    ),

    close_conversation: bt(
      'close_conversation',
      'Encerra a conversa quando o cliente desiste do atendimento.',
      z.object({
        reason: z
          .string()
          .describe('Motivo do encerramento conforme relatado pelo cliente.'),
      }),
      bridge,
    ),
  };
}

// ─── Tool Sets per Intent ───────────────────────────────────────────────────

export function getToolsForIntent(
  intent: string,
  bridge: BridgeFn,
  options: {
    extraTools?: Record<string, any>;
    allowedToolNames?: string[];
  } = {},
) {
  const { extraTools = {}, allowedToolNames = [] } = options;
  const shared = createSharedTools(bridge);

  let tools: Record<string, any>;

  switch (intent) {
    case 'NEW_SALES':
      tools = {
        ...createSalesTools(bridge),
        ...createFaqTools(bridge),
        ...shared,
        ...extraTools,
      };
      break;
    case 'MANAGE_APPOINTMENT':
      tools = {
        ...createManagementTools(bridge),
        ...createFaqTools(bridge),
        ...shared,
        ...extraTools,
      };
      break;
    case 'FAQ_SUPPORT':
      tools = { ...createFaqTools(bridge), ...shared, ...extraTools };
      break;
    case 'ADMIN_COMMAND':
      tools = { ...createAdminTools(bridge), ...shared, ...extraTools };
      break;
    default:
      tools = { ...shared, ...extraTools };
      break;
  }

  if (!allowedToolNames.length) {
    return tools;
  }

  const whitelist = new Set(allowedToolNames);
  return Object.fromEntries(
    Object.entries(tools).filter(([toolName]) => whitelist.has(toolName)),
  );
}
