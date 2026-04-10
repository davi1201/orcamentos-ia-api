// src/ai-agent/ai-tool-executor.service.ts
import { Injectable, Inject, forwardRef, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { AppointmentService } from '../appointment/appointment.service';
import { AsaasService } from '../payment/asaas.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { PipelineManagerService } from './pipeline-manager.service';
import { AiDebugService } from './utils/ai-debug.service';
import { AiRuntimeKeysService } from './ai-runtime-keys.service';
import {
  isReturningClientAnswer,
  isReturningFromNotes,
  buildFirstTimeTag,
} from './utils/first-time-answer.util';
import { PipelineState } from '@prisma/client';
import { brDayjs } from '../common/utils/date';

@Injectable()
export class AiToolExecutorService {
  private readonly logger = new Logger(AiToolExecutorService.name);

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private appointmentService: AppointmentService,
    private asaasService: AsaasService,
    @Inject(forwardRef(() => WhatsappService))
    private whatsappService: WhatsappService,
    private pipelineManager: PipelineManagerService,
    private aiDebug: AiDebugService,
    private aiRuntimeKeys: AiRuntimeKeysService,
  ) {}

  public getToolDefinitions(tenantId: string): any[] {
    return [
      {
        type: 'function',
        function: {
          name: 'save_custom_answer',
          description:
            'Salva a resposta do cliente para uma pergunta de triagem. Use o questionId EXATO que aparece no prompt (ex: UUID ou "system_first_time").',
          parameters: {
            type: 'object',
            properties: {
              questionId: {
                type: 'string',
                description:
                  'UUID real da pergunta conforme aparece no estado do prompt. Nunca invente IDs.',
              },
              answer: {
                type: 'string',
                description: 'Texto da resposta do cliente.',
              },
            },
            required: ['questionId', 'answer'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'select_services',
          description:
            'Registra os serviços escolhidos pelo cliente. Use os UUIDs reais dos serviços retornados por list_services.',
          parameters: {
            type: 'object',
            properties: {
              serviceIds: {
                type: 'array',
                items: { type: 'string' },
                description: 'Array de UUIDs dos serviços escolhidos.',
              },
            },
            required: ['serviceIds'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'get_available_slots',
          description:
            'Busca horários disponíveis para agendamento (já respeita agenda, bloqueios e pausas do profissional). SEMPRE chame esta ferramenta antes de sugerir horários — nunca invente horários.',
          parameters: {
            type: 'object',
            properties: {
              serviceId: {
                type: 'string',
                description: 'UUID do serviço.',
              },
              date: {
                type: 'string',
                description: 'Data no formato AAAA-MM-DD.',
              },
              professionalId: {
                type: 'string',
                description: 'UUID do profissional (opcional).',
              },
              period: {
                type: 'string',
                enum: ['manha', 'tarde', 'noite'],
                description: 'Filtro de período (opcional).',
              },
              time: {
                type: 'string',
                description:
                  'Horário desejado no formato HH:mm (opcional, usado para priorizar opções próximas).',
              },
            },
            required: ['serviceId', 'date'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'create_appointment',
          description:
            'Efetiva a criação de um agendamento. Só chame após o cliente confirmar o resumo.',
          parameters: {
            type: 'object',
            properties: {
              serviceIds: {
                type: 'array',
                items: { type: 'string' },
                description: 'Array de UUIDs dos serviços.',
              },
              professionalId: {
                type: 'string',
                description: 'UUID do profissional.',
              },
              datetime: {
                type: 'string',
                description:
                  'Data/hora ISO 8601 (ex: 2026-03-25T10:00:00-03:00).',
              },
              attendeeName: {
                type: 'string',
                description:
                  'Nome da pessoa que será atendida (quando o agendamento for para terceiro).',
              },
              attendeePhone: {
                type: 'string',
                description:
                  'Telefone da pessoa que será atendida (quando o agendamento for para terceiro).',
              },
              paymentMethodId: {
                type: 'string',
                description:
                  'UUID da forma de pagamento escolhida pelo cliente (retornado por select_payment_method).',
              },
            },
            required: ['serviceIds', 'professionalId', 'datetime'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'set_third_party',
          description:
            'Use SOMENTE quando o cliente EXPLICITAMENTE disser que o agendamento é para OUTRA PESSOA (ex: "para minha esposa", "para meu filho"). NUNCA use se o cliente está agendando para si mesmo.',
          parameters: {
            type: 'object',
            properties: {
              attendeeName: {
                type: 'string',
                description: 'Nome da pessoa que será atendida.',
              },
              attendeePhone: {
                type: 'string',
                description: 'Telefone da pessoa que será atendida (opcional).',
              },
            },
            required: ['attendeeName'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'update_client_name',
          description:
            'Atualiza o nome do cliente no sistema. Use quando o cliente informar seu nome.',
          parameters: {
            type: 'object',
            properties: {
              name: {
                type: 'string',
                description: 'Nome completo ou primeiro nome do cliente.',
              },
            },
            required: ['name'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'update_client_cpf',
          description: 'Atualiza o CPF do cliente no sistema.',
          parameters: {
            type: 'object',
            properties: {
              cpf: {
                type: 'string',
                description: 'Apenas os 11 dígitos numéricos do CPF.',
              },
            },
            required: ['cpf'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'update_client_birth_date',
          description: 'Atualiza a data de nascimento do cliente no sistema.',
          parameters: {
            type: 'object',
            properties: {
              birthDate: {
                type: 'string',
                description:
                  'Data de nascimento no formato YYYY-MM-DD (ex: 1990-05-15).',
              },
            },
            required: ['birthDate'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'get_screening_questions',
          description:
            'Consulta quais perguntas de triagem estão pendentes para o cliente.',
          parameters: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'list_services',
          description:
            'Lista serviços disponíveis com preços e durações. Retorna somente serviços que possuem pelo menos um profissional elegível (ativo, com serviço vinculado e horário configurado). Pode filtrar por categoria retornada em list_service_categories.',
          parameters: {
            type: 'object',
            properties: {
              professionalId: {
                type: 'string',
                description: 'UUID do profissional para filtrar (opcional).',
              },
              categoryId: {
                type: 'string',
                description:
                  'UUID da categoria escolhida (retornado por list_service_categories). Use "__uncategorized__" para serviços sem categoria.',
              },
              searchTerm: {
                type: 'string',
                description: 'Termo para buscar serviço por nome (opcional).',
              },
            },
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'list_professionals',
          description:
            'Lista profissionais elegíveis para atendimento (ativos, com serviços vinculados e horário configurado).',
          parameters: {
            type: 'object',
            properties: {
              serviceId: {
                type: 'string',
                description:
                  'UUID de serviço para filtrar profissionais que atendem esse serviço (opcional).',
              },
              serviceIds: {
                type: 'array',
                items: { type: 'string' },
                description:
                  'Lista de UUIDs de serviços para filtrar profissionais que atendem ao conjunto informado (opcional).',
              },
            },
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'cancel_appointment',
          description: 'Cancela um agendamento existente pelo ID.',
          parameters: {
            type: 'object',
            properties: {
              appointmentId: {
                type: 'string',
                description: 'UUID do agendamento a cancelar.',
              },
              reason: {
                type: 'string',
                description: 'Motivo do cancelamento.',
              },
            },
            required: ['appointmentId'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'update_appointment',
          description: 'Altera data/hora de um agendamento existente.',
          parameters: {
            type: 'object',
            properties: {
              appointmentId: {
                type: 'string',
                description: 'UUID do agendamento.',
              },
              newDatetime: {
                type: 'string',
                description: 'Nova data/hora ISO 8601.',
              },
            },
            required: ['appointmentId', 'newDatetime'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'update_appointment_services',
          description:
            'Adiciona ou remove serviços de um agendamento existente. Valida conflitos de horário automaticamente.',
          parameters: {
            type: 'object',
            properties: {
              appointmentId: {
                type: 'string',
                description: 'UUID do agendamento a modificar.',
              },
              serviceIds: {
                type: 'array',
                items: { type: 'string' },
                description:
                  'Lista COMPLETA de UUIDs dos serviços que o agendamento deve ter após a alteração. Ex: para remover um serviço, envie a lista sem ele.',
              },
            },
            required: ['appointmentId', 'serviceIds'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'confirm_appointment',
          description:
            'Confirma um agendamento existente (muda status de SCHEDULED para CONFIRMED). Use quando o cliente confirmar presença.',
          parameters: {
            type: 'object',
            properties: {
              appointmentId: {
                type: 'string',
                description: 'UUID do agendamento a confirmar.',
              },
            },
            required: ['appointmentId'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'get_business_hours',
          description: 'Consulta horários de funcionamento do estabelecimento.',
          parameters: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'get_tenant_faq_info',
          description:
            'Consulta informações do estabelecimento cadastradas pelo tenant: formas de pagamento, método de trabalho, descontos, convênios e outras informações gerais. Use quando o cliente perguntar sobre qualquer um desses temas.',
          parameters: {
            type: 'object',
            properties: {
              category: {
                type: 'string',
                enum: [
                  'PAYMENT_METHODS',
                  'WORK_METHOD',
                  'DISCOUNTS',
                  'INSURANCE',
                  'GENERAL',
                ],
                description:
                  'Categoria para filtrar. Se omitida, retorna todas as informações ativas.',
              },
            },
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'list_service_packages',
          description:
            'Lista pacotes de serviços disponíveis com preços. Use serviceId para filtrar somente pacotes que incluam o serviço escolhido pelo cliente.',
          parameters: {
            type: 'object',
            properties: {
              serviceId: {
                type: 'string',
                description:
                  'UUID do serviço selecionado pelo cliente. Se informado, retorna apenas pacotes que incluam esse serviço.',
              },
            },
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'register_urgent_queue',
          description:
            'Registra o cliente na fila de urgência quando não há horários disponíveis para hoje. O sistema notificará o cliente automaticamente se um horário for liberado por cancelamento.',
          parameters: {
            type: 'object',
            properties: {
              serviceId: {
                type: 'string',
                description: 'UUID do serviço desejado.',
              },
              reason: {
                type: 'string',
                description:
                  'Motivo da urgência informado pelo cliente (ex: dor intensa, emergência).',
              },
            },
            required: ['serviceId', 'reason'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'register_complaint',
          description:
            'Registra uma reclamação do cliente. Use quando o cliente expressar insatisfação, reclamação ou feedback negativo sobre atendimento, serviço, profissional, atraso, etc.',
          parameters: {
            type: 'object',
            properties: {
              category: {
                type: 'string',
                enum: [
                  'atendimento',
                  'atraso',
                  'preco',
                  'profissional',
                  'estrutura',
                  'comunicacao',
                  'outros',
                ],
                description: 'Categoria da reclamação.',
              },
              description: {
                type: 'string',
                description:
                  'Descrição detalhada da reclamação conforme relatado pelo cliente.',
              },
            },
            required: ['category', 'description'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'list_service_categories',
          description:
            'Lista as categorias de serviços disponíveis. Use quando o estabelecimento tem muitos serviços organizados por categoria.',
          parameters: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'get_client_recommendation',
          description:
            'Busca recomendação de serviço ativa para o cliente. Use para verificar se o profissional indicou algum serviço específico após a última consulta.',
          parameters: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'get_client_active_packages',
          description:
            'Verifica se o cliente possui pacotes ativos com sessões disponíveis.',
          parameters: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'check_subscription_balance',
          description:
            'Verifica se o cliente possui assinatura ativa e retorna o saldo de sessões do mês atual por serviço.',
          parameters: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'buy_package',
          description:
            'Inicia a compra de um pacote para o cliente. Gera link de pagamento no Asaas. Requer que o cliente já tenha CPF cadastrado.',
          parameters: {
            type: 'object',
            properties: {
              packageId: {
                type: 'string',
                description:
                  'UUID do PACOTE (campo "packageId" retornado por list_service_packages). ⚠️ NÃO use o serviceId — use o packageId.',
              },
            },
            required: ['packageId'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'select_payment_method',
          description:
            'Registra a forma de pagamento escolhida pelo cliente. Use após o cliente informar como deseja pagar.',
          parameters: {
            type: 'object',
            properties: {
              methodId: {
                type: 'string',
                description: 'UUID da forma de pagamento escolhida.',
              },
            },
            required: ['methodId'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'close_conversation',
          description:
            'Encerra a conversa quando o cliente desiste do atendimento. Use quando o cliente disser "não quero mais", "desisto", "deixa pra lá", "não preciso", etc.',
          parameters: {
            type: 'object',
            properties: {
              reason: {
                type: 'string',
                description:
                  'Motivo do encerramento conforme relatado pelo cliente.',
              },
            },
            required: ['reason'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'request_human',
          description:
            'Transfere o atendimento para um atendente humano. Use quando o cliente pedir explicitamente para falar com uma pessoa, atendente, humano, gerente, ou dono.',
          parameters: {
            type: 'object',
            properties: {
              reason: {
                type: 'string',
                description:
                  'Motivo pelo qual o cliente deseja falar com um humano.',
              },
            },
            required: ['reason'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'get_client_appointments',
          description:
            'Busca os agendamentos do cliente. Retorna agendamentos futuros com código, serviço, profissional, data e status.',
          parameters: {
            type: 'object',
            properties: {
              status: {
                type: 'string',
                description:
                  'Filtrar por status: "upcoming" (futuros agendados/confirmados) ou "all" (todos). Padrão: upcoming.',
              },
            },
            required: [],
          },
        },
      },
    ];
  }

  public getAdminToolDefinitions(): any[] {
    return [
      {
        type: 'function',
        function: {
          name: 'admin_list_appointments',
          description:
            'Lista agendamentos do profissional. Por padrão retorna futuros (SCHEDULED/CONFIRMED). Use status "all" para ver todos.',
          parameters: {
            type: 'object',
            properties: {
              status: {
                type: 'string',
                description: '"upcoming" (padrão) ou "all".',
              },
              date: {
                type: 'string',
                description:
                  'Filtrar por data específica (YYYY-MM-DD). Se omitido, retorna todos os futuros.',
              },
            },
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'admin_cancel_appointment',
          description:
            'Cancela um agendamento do profissional. Requer o appointmentId e o motivo. O cliente será notificado via WhatsApp automaticamente.',
          parameters: {
            type: 'object',
            properties: {
              appointmentId: {
                type: 'string',
                description: 'ID do agendamento a cancelar.',
              },
              reason: {
                type: 'string',
                description:
                  'Motivo do cancelamento (OBRIGATÓRIO). Pergunte ao profissional antes de cancelar.',
              },
            },
            required: ['appointmentId', 'reason'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'admin_reschedule_appointment',
          description:
            'Reagenda um agendamento do profissional para novo horário.',
          parameters: {
            type: 'object',
            properties: {
              appointmentId: {
                type: 'string',
                description: 'ID do agendamento a reagendar.',
              },
              newDatetime: {
                type: 'string',
                description:
                  'Novo horário no formato ISO 8601 (ex: 2026-04-01T14:00:00).',
              },
            },
            required: ['appointmentId', 'newDatetime'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'admin_block_schedule',
          description:
            'Bloqueia um período na agenda do profissional. Nenhum agendamento poderá ser feito nesse período.',
          parameters: {
            type: 'object',
            properties: {
              startAt: {
                type: 'string',
                description: 'Início do bloqueio em ISO 8601.',
              },
              endAt: {
                type: 'string',
                description: 'Fim do bloqueio em ISO 8601.',
              },
              reason: {
                type: 'string',
                description: 'Motivo do bloqueio (ex: "Reunião", "Folga").',
              },
            },
            required: ['startAt', 'endAt'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'admin_list_schedule_blocks',
          description: 'Lista os bloqueios de agenda do profissional.',
          parameters: {
            type: 'object',
            properties: {
              startDate: {
                type: 'string',
                description: 'Data inicial (YYYY-MM-DD). Padrão: hoje.',
              },
              endDate: {
                type: 'string',
                description:
                  'Data final (YYYY-MM-DD). Padrão: 30 dias à frente.',
              },
            },
            required: [],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'admin_remove_schedule_block',
          description: 'Remove um bloqueio de agenda do profissional.',
          parameters: {
            type: 'object',
            properties: {
              blockId: {
                type: 'string',
                description: 'ID do bloqueio a remover.',
              },
            },
            required: ['blockId'],
          },
        },
      },
    ];
  }

  public async execute(
    tenantId: string,
    clientPhone: string,
    toolName: string,
    args: any,
  ): Promise<string> {
    this.logger.debug(
      `[Tool:${toolName}] CALL | tenantId=${tenantId} | Args: ${JSON.stringify(args)}`,
    );

    const startTime = Date.now();
    let result: string;

    try {
      result = await this.executeTool(tenantId, clientPhone, toolName, args);
    } catch (error: any) {
      this.logger.error(`Error executing tool ${toolName}: ${error.message}`);
      result = JSON.stringify({
        error: 'EXECUTION_FAILED',
        message: error.message,
      });
    }

    await this.aiDebug.logToolExecution({
      tenantId,
      phone: clientPhone,
      toolName,
      args,
      result,
      durationMs: Date.now() - startTime,
    });

    return result;
  }

  private async executeTool(
    tenantId: string,
    clientPhone: string,
    toolName: string,
    args: any,
  ): Promise<string> {
    switch (toolName) {
      case 'save_custom_answer': {
        const qId = args.questionId;
        const answer = (args.answer || '').trim();

        // Rejeitar respostas vazias — a IA DEVE perguntar antes de salvar
        if (!answer && qId !== 'system_first_time') {
          return JSON.stringify({
            error: 'EMPTY_ANSWER',
            message:
              'A resposta não pode ser vazia. Você DEVE perguntar ao cliente antes de salvar a resposta.',
            questionId: qId,
          });
        }

        if (qId === 'system_first_time') {
          const client = await this.prisma.client.findFirst({
            where: { tenantId: tenantId, phone: clientPhone },
          });
          if (client) {
            // Salvar resposta em formato estruturado parseável no campo notes
            const tag = buildFirstTimeTag(answer || 'sim');
            const existingNotes = client.notes || '';
            // Remover tag anterior se existir (para upsert)
            const cleanedNotes = existingNotes
              .replace(/\[SYSTEM_FIRST_TIME:[^\]]*\]/g, '')
              .trim();
            await this.prisma.client.update({
              where: { id: client.id },
              data: { notes: cleanedNotes ? `${cleanedNotes}\n${tag}` : tag },
            });
          }
          return JSON.stringify({ success: true });
        }

        const question = await this.prisma.aiQuestion.findUnique({
          where: { id: qId },
        });
        if (!question) {
          this.logger.warn(
            `[save_custom_answer] questionId "${qId}" NOT FOUND. Likely hallucinated ID.`,
          );
          const validQuestions = await this.prisma.aiQuestion.findMany({
            where: { aiConfig: { tenantId: tenantId } },
            select: { id: true, text: true },
            orderBy: { order: 'asc' },
          });
          return JSON.stringify({
            error: 'QUESTION_NOT_FOUND',
            message: `questionId "${qId}" não existe. Use SOMENTE os IDs listados abaixo.`,
            validQuestionIds: validQuestions.map((q) => ({
              id: q.id,
              text: q.text,
            })),
          });
        }

        const client = await this.prisma.client.findFirst({
          where: { tenantId: tenantId, phone: clientPhone },
        });
        if (!client) return JSON.stringify({ error: 'CLIENT_NOT_FOUND' });

        await this.prisma.clientAnswer.upsert({
          where: {
            clientId_questionId: {
              clientId: client.id,
              questionId: qId,
            },
          },
          create: {
            clientId: client.id,
            questionId: qId,
            answer: answer,
          },
          update: { answer: answer },
        });
        return JSON.stringify({ success: true });
      }

      case 'select_services': {
        const requestedIds: string[] = args.serviceIds || [];

        // Detect hallucinated IDs (non-UUID format)
        const uuidRegex =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const hallucinatedIds = requestedIds.filter(
          (id) => !uuidRegex.test(id),
        );
        if (hallucinatedIds.length > 0) {
          this.logger.warn(
            `[select_services] Hallucinated IDs detected: ${hallucinatedIds.join(', ')}`,
          );
          const allServices = await this.prisma.service.findMany({
            where: { tenantId: tenantId, isActive: true, deletedAt: null },
            select: { id: true, name: true, price: true, durationMin: true },
          });
          return JSON.stringify({
            error: 'HALLUCINATED_SERVICE_IDS',
            message: `Os IDs "${hallucinatedIds.join(', ')}" NÃO são UUIDs válidos. Você INVENTOU esses IDs. Use os serviços abaixo para chamar select_services com os IDs (UUID) corretos. NÃO chame outra ferramenta — chame select_services novamente com os UUIDs da lista abaixo.`,
            availableServices: allServices,
          });
        }

        const validServices = await this.prisma.service.findMany({
          where: {
            tenantId: tenantId,
            id: { in: requestedIds },
            isActive: true,
            deletedAt: null,
          },
          select: { id: true, name: true, price: true, isEntryLevel: true },
        });
        const validIds = validServices.map((s) => s.id);
        const invalidIds = requestedIds.filter((id) => !validIds.includes(id));

        if (invalidIds.length > 0 || validIds.length === 0) {
          const allServices = await this.prisma.service.findMany({
            where: { tenantId: tenantId, isActive: true, deletedAt: null },
            select: { id: true, name: true, price: true, durationMin: true },
          });
          return JSON.stringify({
            error: 'INVALID_SERVICE_IDS',
            message: `IDs inválidos: ${invalidIds.join(', ')}. Use SOMENTE os IDs da lista abaixo.`,
            availableServices: allServices,
          });
        }

        return JSON.stringify({
          success: true,
          serviceIds: validIds,
          services: validServices,
        });
      }

      case 'get_available_slots': {
        // Resolve serviceId: use args.serviceId, fallback to state.selectedServiceIds
        let serviceId = args.serviceId;
        const stateServiceIds = args.state?.selectedServiceIds;

        // Validate serviceId exists in DB
        if (serviceId) {
          const svc = await this.prisma.service.findFirst({
            where: {
              id: serviceId,
              tenantId: tenantId,
              isActive: true,
              deletedAt: null,
            },
            select: { id: true },
          });
          if (!svc) {
            this.logger.warn(
              `[get_available_slots] serviceId ${serviceId} not found, trying fallback`,
            );
            serviceId = null;
          }
        }

        // Fallback to state.selectedServiceIds
        if (!serviceId && stateServiceIds?.length) {
          for (const sid of stateServiceIds) {
            const svc = await this.prisma.service.findFirst({
              where: {
                id: sid,
                tenantId: tenantId,
                isActive: true,
                deletedAt: null,
              },
              select: { id: true },
            });
            if (svc) {
              serviceId = sid;
              break;
            }
          }
        }

        if (!serviceId) {
          const allServices = await this.prisma.service.findMany({
            where: { tenantId: tenantId, isActive: true, deletedAt: null },
            select: { id: true, name: true },
            take: 5,
          });
          return JSON.stringify({
            error: 'INVALID_SERVICE_ID',
            message:
              'serviceId inválido. Use list_services para obter IDs reais.',
            sampleServices: allServices,
          });
        }

        // Usar calculateAvailableSlots que já trata lead-time, período e fallback
        const serviceIds = stateServiceIds?.length
          ? stateServiceIds
          : [serviceId];
        const slotsResult =
          await this.appointmentService.calculateAvailableSlots(
            tenantId,
            serviceIds,
            args.professionalId,
            args.date,
            args.period,
          );

        // Se retornou erro ou mensagem (nenhum slot)
        if (slotsResult && !Array.isArray(slotsResult)) {
          return JSON.stringify(slotsResult);
        }

        const allSlots = slotsResult as any[];

        const normalizeRequestedTime = (raw: unknown): string | null => {
          if (typeof raw !== 'string') return null;
          const text = raw.trim().toLowerCase();
          const match = text.match(/^(\d{1,2})(?::?(\d{2}))?h?$/);
          if (!match) return null;
          const hour = Number(match[1]);
          const minute = Number(match[2] ?? '00');
          if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
          return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
        };

        const requestedTime = normalizeRequestedTime(
          args.time || args.state?.selectedTime,
        );

        let slotsForResponse = [...allSlots];
        let requestedTimeAvailable: boolean | undefined;
        let matchedSlot: any | undefined;

        if (requestedTime) {
          const requestedDateTime = args.date
            ? brDayjs(`${args.date}T${requestedTime}:00`)
            : null;
          matchedSlot = allSlots.find(
            (slot: any) => slot.time === requestedTime,
          );
          requestedTimeAvailable = !!matchedSlot;

          slotsForResponse = [...allSlots].sort((a: any, b: any) => {
            if (requestedDateTime?.isValid()) {
              const diffA = Math.abs(
                brDayjs(a.datetime).valueOf() - requestedDateTime.valueOf(),
              );
              const diffB = Math.abs(
                brDayjs(b.datetime).valueOf() - requestedDateTime.valueOf(),
              );
              if (diffA !== diffB) return diffA - diffB;
              return (
                brDayjs(a.datetime).valueOf() - brDayjs(b.datetime).valueOf()
              );
            }

            const toMinutes = (time: string) => {
              const [h, m] = time.split(':').map(Number);
              return h * 60 + m;
            };

            const requestedMin = toMinutes(requestedTime);
            const diffA = Math.abs(toMinutes(a.time) - requestedMin);
            const diffB = Math.abs(toMinutes(b.time) - requestedMin);
            if (diffA !== diffB) return diffA - diffB;
            return a.datetime.localeCompare(b.datetime);
          });
        }

        // Limitar a 12 slots para economia de tokens — priorizando o horário pedido quando informado
        const MAX_SLOTS = 12;
        const slots = slotsForResponse.slice(0, MAX_SLOTS);
        const result: any = {
          slots,
          returnedSlots: slots.length,
          totalSlots: allSlots.length,
          serviceIdUsed: serviceId,
        };

        if (requestedTime) {
          result.requestedTime = requestedTime;
          result.requestedTimeAvailable = requestedTimeAvailable;
          if (matchedSlot) {
            result.requestedSlot = matchedSlot;
          }
        }

        if (slotsForResponse.length > MAX_SLOTS) {
          result.note = `Mostrando ${MAX_SLOTS} de ${slotsForResponse.length} horários. Se o cliente não gostar, chame novamente com period diferente.`;
        }
        return JSON.stringify(result);
      }

      case 'create_appointment': {
        const client = await this.prisma.client.findFirst({
          where: { tenantId: tenantId, phone: clientPhone },
        });
        if (!client) {
          return JSON.stringify({
            error: 'CLIENT_NOT_FOUND',
            userMessage: await this.buildBookingFailureUserMessage(
              tenantId,
              'Não consegui localizar seu cadastro para concluir o agendamento agora.',
            ),
          });
        }

        // Validate datetime format (must be ISO 8601)
        if (!args.datetime || isNaN(new Date(args.datetime).getTime())) {
          return JSON.stringify({
            error: 'INVALID_DATETIME_FORMAT',
            message:
              'O campo datetime é obrigatório e deve estar em formato ISO 8601 (ex: "2026-03-26T16:00:00-03:00"). Copie EXATAMENTE o campo "datetime" retornado por get_available_slots.',
            userMessage: await this.buildBookingFailureUserMessage(
              tenantId,
              'Não consegui confirmar o horário informado para concluir seu agendamento.',
            ),
          });
        }

        // Resolve serviceIds: validate then fallback to state
        let resolvedServiceIds: string[] = args.serviceIds || [];
        const stateIds = args.state?.selectedServiceIds || [];

        // Merge args serviceIds with state serviceIds to ensure all selected services are included
        const mergedIds = Array.from(
          new Set([...resolvedServiceIds, ...stateIds]),
        );

        // Validate merged serviceIds
        if (mergedIds.length > 0) {
          const validServices = await this.prisma.service.findMany({
            where: {
              id: { in: mergedIds },
              tenantId: tenantId,
              isActive: true,
              deletedAt: null,
            },
            select: { id: true },
          });
          resolvedServiceIds = validServices.map((s) => s.id);
        }

        if (resolvedServiceIds.length === 0) {
          const allServices = await this.prisma.service.findMany({
            where: { tenantId: tenantId, isActive: true, deletedAt: null },
            select: { id: true, name: true },
          });
          return JSON.stringify({
            error: 'INVALID_SERVICE_IDS',
            message: 'Nenhum serviço válido. Use um dos IDs abaixo.',
            availableServices: allServices,
            userMessage: await this.buildBookingFailureUserMessage(
              tenantId,
              'Não consegui validar o serviço para concluir o agendamento agora.',
            ),
          });
        }

        // Validate professionalId
        if (args.professionalId) {
          const prof = await this.prisma.professional.findFirst({
            where: {
              id: args.professionalId,
              tenantId: tenantId,
              isActive: true,
              deletedAt: null,
            },
            select: { id: true },
          });
          if (!prof) {
            const profs = await this.prisma.professional.findMany({
              where: {
                tenantId: tenantId,
                isActive: true,
                deletedAt: null,
              },
              select: { id: true, name: true },
            });
            return JSON.stringify({
              error: 'INVALID_PROFESSIONAL_ID',
              message: 'Profissional não encontrado. Use um dos IDs abaixo.',
              availableProfessionals: profs,
              userMessage: await this.buildBookingFailureUserMessage(
                tenantId,
                'Não consegui validar o profissional para concluir o agendamento agora.',
              ),
            });
          }
        }

        // ── Validate datetime against real available slots ──
        // This prevents the AI from inventing or miscalculating datetimes
        if (args.datetime && !args.isSimulation) {
          try {
            const slotsResult =
              await this.appointmentService.calculateAvailableSlots(
                tenantId,
                resolvedServiceIds,
                args.professionalId,
                args.datetime.split('T')[0], // extract date portion
                undefined,
              );

            if (Array.isArray(slotsResult)) {
              const requestedTime = new Date(args.datetime).getTime();
              const matchingSlot = slotsResult.find((slot: any) => {
                const slotTime = new Date(slot.datetime).getTime();
                return Math.abs(slotTime - requestedTime) < 60000; // 1 min tolerance
              });

              if (!matchingSlot) {
                this.logger.warn(
                  `[create_appointment] Datetime ${args.datetime} NOT in available slots. Rejecting.`,
                );
                // Return available slots so AI can offer correct ones
                const nearestSlots = slotsResult.slice(0, 10);
                return JSON.stringify({
                  error: 'INVALID_DATETIME',
                  message: `O horário ${args.datetime} NÃO está disponível. Use EXATAMENTE um dos horários abaixo (campo "datetime").`,
                  availableSlots: nearestSlots.map((s: any) => ({
                    datetime: s.datetime,
                    time: s.time,
                    professional: s.professional,
                    professionalId: s.professionalId,
                  })),
                  userMessage: await this.buildBookingFailureUserMessage(
                    tenantId,
                    'Não consegui concluir o agendamento porque esse horário não está mais disponível.',
                  ),
                });
              }
            }
          } catch (slotCheckError: any) {
            this.logger.warn(
              `[create_appointment] Slot validation failed: ${slotCheckError.message}. Proceeding with conflict check only.`,
            );
          }
        }

        const createData: any = {
          clientId: client.id,
          professionalId: args.professionalId,
          serviceIds: resolvedServiceIds,
          startAt: args.datetime,
        };

        // Third-party: use attendee info from args or state
        const attendeeName = args.attendeeName || args.state?.attendeeName;
        const attendeePhone = args.attendeePhone || args.state?.attendeePhone;
        if (attendeeName) {
          createData.attendeeName = attendeeName;
          if (attendeePhone) createData.attendeePhone = attendeePhone;
        }

        try {
          // Em simulação, retornar mock de sucesso sem criar agendamento real
          if (args.isSimulation) {
            return JSON.stringify({
              success: true,
              appointmentCode: `SIM-${Date.now().toString(36).toUpperCase().slice(-4)}`,
              note: 'Agendamento simulado — não criado no sistema.',
            });
          }

          const appt = await this.appointmentService.create(
            tenantId,
            createData,
          );

          // Create Payment record if paymentMethodId was provided
          const paymentMethodId =
            args.paymentMethodId || args.state?.selectedPaymentMethodId;
          if (paymentMethodId) {
            try {
              const totalAmount = resolvedServiceIds.length
                ? await this.prisma.service
                    .findMany({
                      where: { id: { in: resolvedServiceIds } },
                      select: { price: true },
                    })
                    .then((svcs) =>
                      svcs.reduce((sum, s) => sum + (Number(s.price) || 0), 0),
                    )
                : 0;

              await this.prisma.payment.create({
                data: {
                  tenantId,
                  appointmentId: appt.id,
                  methodId: paymentMethodId,
                  amount: totalAmount,
                  status: 'PENDING',
                },
              });
            } catch (payErr: any) {
              this.logger.warn(
                `[create_appointment] Payment creation failed: ${payErr.message}`,
              );
            }
          }

          // Fechar conversa para evitar notificações de abandono
          try {
            await this.prisma.conversation.updateMany({
              where: { tenantId, clientPhone, closedAt: null },
              data: {
                status: 'CLOSED',
                closedAt: new Date(),
                closedReason: `Agendamento criado: ${appt.code}`,
              },
            });
            // Limpar Redis para que histórico antigo não polua conversas futuras
            await this.redis.del(
              this.aiRuntimeKeys.globalState(tenantId, clientPhone),
            );
            await this.redis.del(
              this.aiRuntimeKeys.history(tenantId, clientPhone),
            );
            await this.redis.del(
              this.aiRuntimeKeys.legacyGlobalState(tenantId, clientPhone),
            );
            await this.redis.del(
              this.aiRuntimeKeys.legacyHistory(tenantId, clientPhone),
            );
          } catch (closeErr: any) {
            this.logger.warn(
              `[create_appointment] Failed to close conversation: ${closeErr.message}`,
            );
          }

          return JSON.stringify({ success: true, appointmentCode: appt.code });
        } catch (error: any) {
          this.logger.error(`[create_appointment] Failed: ${error.message}`);

          const isConflict =
            error.message?.includes('ocupado') ||
            error.message?.includes('conflito') ||
            error.message?.includes('Conflict');

          if (isConflict) {
            // Conflito de concorrência: retornamos mensagem direta ao cliente
            // com fallback para o link público de autoagendamento.
            return JSON.stringify({
              error: 'SLOT_CONFLICT',
              message:
                'Esse horário acabou de ser ocupado. Chame get_available_slots novamente para ver horários atualizados e ofereça ao cliente.',
              userMessage: await this.buildBookingFailureUserMessage(
                tenantId,
                'Esse horário acabou de ser ocupado e não consegui concluir o agendamento agora.',
              ),
            });
          }

          return JSON.stringify({
            error: 'APPOINTMENT_CREATION_FAILED',
            message: error.message,
            userMessage: await this.buildBookingFailureUserMessage(
              tenantId,
              'Desculpe, não foi possível concluir o agendamento neste momento.',
            ),
          });
        }
      }

      case 'update_client_name': {
        await this.prisma.client.update({
          where: {
            tenantId_phone: { tenantId: tenantId, phone: clientPhone },
          },
          data: { name: args.name },
        });
        return JSON.stringify({ success: true });
      }

      case 'update_client_cpf': {
        await this.prisma.client.update({
          where: {
            tenantId_phone: { tenantId: tenantId, phone: clientPhone },
          },
          data: { cpfCnpj: args.cpf.replace(/\D/g, '') },
        });
        return JSON.stringify({ success: true });
      }

      case 'update_client_birth_date': {
        const dateStr = (args.birthDate || '').trim();
        const parsed = new Date(dateStr + 'T12:00:00');
        if (isNaN(parsed.getTime())) {
          return JSON.stringify({
            error: 'INVALID_DATE',
            message:
              'Data inválida. Peça ao cliente para informar no formato DD/MM/AAAA.',
          });
        }
        await this.prisma.client.update({
          where: {
            tenantId_phone: { tenantId: tenantId, phone: clientPhone },
          },
          data: { birthDate: parsed },
        });
        return JSON.stringify({ success: true });
      }

      case 'set_third_party': {
        const name = (args.attendeeName || '').trim();
        if (!name) {
          return JSON.stringify({
            error: 'MISSING_NAME',
            message: 'Informe o nome da pessoa que será atendida.',
          });
        }

        // Validar que não estão marcando o próprio cliente como terceiro
        const currentClient = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
          select: { name: true },
        });
        if (
          currentClient?.name &&
          currentClient.name.toLowerCase().trim() === name.toLowerCase()
        ) {
          return JSON.stringify({
            error: 'SAME_CLIENT',
            message: `"${name}" é o próprio cliente desta conversa. set_third_party é SOMENTE para quando o agendamento é para OUTRA PESSOA. Prossiga normalmente sem marcar como terceiro.`,
          });
        }
        // State will be updated by the sales machine after tool execution
        return JSON.stringify({
          success: true,
          isThirdParty: true,
          attendeeName: name,
          attendeePhone: (args.attendeePhone || '').trim() || null,
        });
      }

      case 'get_screening_questions': {
        const tenant = await this.prisma.tenant.findUnique({
          where: { id: tenantId },
          include: { aiConfig: { include: { questions: true } } },
        });
        if (!tenant || !tenant.aiConfig)
          return JSON.stringify({ questions: [] });
        return JSON.stringify({ questions: tenant.aiConfig.questions });
      }

      case 'list_services': {
        const where: any = {
          tenantId,
          isActive: true,
          deletedAt: null,
        };

        let eligibleProfessionalIds: string[] = [];

        // Filtrar por categoria quando informado
        if (args.categoryId) {
          const requestedCategoryId = String(args.categoryId).trim();

          if (requestedCategoryId === '__uncategorized__') {
            where.categories = { none: {} };
          } else {
            const categoryExists = await this.prisma.serviceCategory.findFirst({
              where: {
                id: requestedCategoryId,
                tenantId,
                isActive: true,
              },
              select: { id: true },
            });

            if (!categoryExists) {
              return JSON.stringify({
                error: 'INVALID_CATEGORY_ID',
                message:
                  'Categoria inválida para este estabelecimento. Use list_service_categories para obter IDs válidos.',
              });
            }

            where.categories = {
              some: {
                categoryId: requestedCategoryId,
              },
            };
          }
        }

        // Filtrar por profissional elegível (ativo + horário configurado + serviço vinculado)
        if (args.professionalId) {
          const requestedProfessionalId = String(args.professionalId).trim();
          const availableProfessionalIds =
            await this.getBookableProfessionalIds(tenantId);

          if (!availableProfessionalIds.includes(requestedProfessionalId)) {
            return JSON.stringify([]);
          }

          eligibleProfessionalIds = [requestedProfessionalId];
        } else {
          eligibleProfessionalIds =
            await this.getBookableProfessionalIds(tenantId);
        }

        if (eligibleProfessionalIds.length === 0) {
          return JSON.stringify([]);
        }

        // Nunca oferecer serviço sem profissional elegível para executar
        where.professionals = {
          some: {
            professionalId: { in: eligibleProfessionalIds },
          },
        };

        // Excluir serviço de avaliação para clientes que já realizaram atendimentos
        // ou que informaram que já são clientes nas perguntas de triagem
        const client = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
          select: { id: true, totalVisits: true, notes: true },
        });

        let isReturningClient = client && client.totalVisits > 0;

        if (!isReturningClient && client) {
          if (isReturningFromNotes(client.notes)) {
            isReturningClient = true;
          }
        }

        if (isReturningClient) {
          where.isEntryLevel = false;
        }

        if (args.searchTerm) {
          where.name = {
            contains: args.searchTerm,
            mode: 'insensitive',
          };
        }

        const services = await this.prisma.service.findMany({
          where,
          orderBy: { name: 'asc' },
        });

        // Limitar resultado para economia de tokens
        const MAX_SERVICES = 15;
        const trimmed = services.slice(0, MAX_SERVICES).map((s) => ({
          serviceId: s.id,
          name: s.name,
          ...(s.description ? { description: s.description } : {}),
          price: s.price,
        }));

        if (services.length > MAX_SERVICES) {
          return JSON.stringify({
            services: trimmed,
            returned: trimmed.length,
            total: services.length,
            note: `Mostrando ${MAX_SERVICES} de ${services.length}. Use searchTerm para filtrar.`,
          });
        }

        return JSON.stringify(trimmed);
      }

      case 'list_professionals': {
        const explicitServiceIds = Array.isArray(args.serviceIds)
          ? args.serviceIds
          : [];
        const serviceId =
          typeof args.serviceId === 'string' ? args.serviceId : undefined;
        const stateServiceIds = Array.isArray(args.state?.selectedServiceIds)
          ? args.state.selectedServiceIds
          : [];
        const requestedServiceIds = Array.from(
          new Set(
            [
              ...explicitServiceIds,
              ...(serviceId ? [serviceId] : []),
              ...stateServiceIds,
            ]
              .map((id) => (typeof id === 'string' ? id.trim() : ''))
              .filter(Boolean),
          ),
        );

        const profs = await this.getBookableProfessionals(
          tenantId,
          requestedServiceIds.length > 0 ? requestedServiceIds : undefined,
        );

        const lpClient = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
          select: { id: true },
        });

        let lastProfId: string | null = null;
        if (lpClient) {
          const lastAppt = await this.prisma.appointment.findFirst({
            where: {
              tenantId,
              clientId: lpClient.id,
              status: 'COMPLETED',
            },
            orderBy: { startAt: 'desc' },
            select: { professionalId: true },
          });
          lastProfId = lastAppt?.professionalId || null;
        }

        return JSON.stringify(
          profs.map((p) => ({
            professionalId: p.id,
            name: p.name,
            sex: p.sex,
            description: p.description,
            isLastAttended: p.id === lastProfId,
          })),
        );
      }

      case 'confirm_appointment': {
        const appt = await this.prisma.appointment.findFirst({
          where: { id: args.appointmentId, tenantId, status: 'SCHEDULED' },
        });
        if (!appt) {
          return JSON.stringify({
            error: true,
            message: 'Agendamento não encontrado ou já confirmado/cancelado.',
          });
        }
        await this.prisma.appointment.update({
          where: { id: args.appointmentId },
          data: { status: 'CONFIRMED' },
        });
        return JSON.stringify({
          success: true,
          message: 'Agendamento confirmado com sucesso.',
        });
      }

      case 'cancel_appointment': {
        await this.appointmentService.cancel(
          tenantId,
          args.appointmentId,
          args.reason,
        );
        return JSON.stringify({ success: true });
      }

      case 'update_appointment': {
        // Buscar agendamento atual para recalcular endAt com base na duração dos serviços
        const existingAppt = await this.prisma.appointment.findFirst({
          where: { id: args.appointmentId, tenantId },
          include: { services: { include: { service: true } } },
        });

        if (!existingAppt) {
          return JSON.stringify({
            error: true,
            message: 'Agendamento não encontrado.',
          });
        }

        const totalDuration = existingAppt.services.reduce(
          (acc, s) => acc + (s.service?.durationMin || 30),
          0,
        );
        const newStart = brDayjs(args.newDatetime);
        const newEnd = newStart.add(totalDuration, 'minute');

        await this.appointmentService.update(tenantId, args.appointmentId, {
          startAt: newStart.toISOString(),
          endAt: newEnd.toISOString(),
          status: 'SCHEDULED',
        } as any);
        return JSON.stringify({ success: true });
      }

      case 'update_appointment_services': {
        const appt = await this.prisma.appointment.findFirst({
          where: { id: args.appointmentId, tenantId },
          include: {
            services: { include: { service: true } },
            professional: true,
          },
        });

        if (!appt) {
          return JSON.stringify({
            error: true,
            message: 'Agendamento não encontrado.',
          });
        }

        const newServiceIds: string[] = args.serviceIds || [];
        if (newServiceIds.length === 0) {
          return JSON.stringify({
            error: true,
            message:
              'O agendamento precisa ter pelo menos 1 serviço. Para cancelar completamente, use cancel_appointment.',
          });
        }

        // Validar que os serviços existem
        const newServices = await this.prisma.service.findMany({
          where: {
            id: { in: newServiceIds },
            tenantId,
            isActive: true,
            deletedAt: null,
          },
        });

        if (newServices.length !== newServiceIds.length) {
          const validIds = newServices.map((s) => s.id);
          const invalidIds = newServiceIds.filter(
            (id) => !validIds.includes(id),
          );
          return JSON.stringify({
            error: 'INVALID_SERVICE_IDS',
            message: `IDs inválidos: ${invalidIds.join(', ')}. Use list_services para obter os IDs corretos.`,
          });
        }

        // Calcular nova duração total
        const newTotalDuration = newServices.reduce(
          (acc, s) => acc + s.durationMin,
          0,
        );
        const apptStart = brDayjs(appt.startAt);
        const newEndAt = apptStart.add(newTotalDuration, 'minute');

        // Verificar conflito com o próximo agendamento do profissional
        const nextAppt = await this.prisma.appointment.findFirst({
          where: {
            tenantId,
            professionalId: appt.professionalId,
            id: { not: appt.id },
            status: { in: ['SCHEDULED', 'CONFIRMED'] },
            startAt: { gte: appt.startAt },
          },
          orderBy: { startAt: 'asc' },
        });

        if (nextAppt && brDayjs(nextAppt.startAt).isBefore(newEndAt)) {
          const nextTime = brDayjs(nextAppt.startAt).format('HH:mm');
          return JSON.stringify({
            error: 'SCHEDULE_CONFLICT',
            message: `Não é possível alterar os serviços: a nova duração total seria ${newTotalDuration}min, mas o profissional tem outro atendimento às ${nextTime}. O agendamento terminaria às ${newEndAt.format('HH:mm')}, ultrapassando o horário.`,
          });
        }

        // Atualizar serviços e endAt
        await this.appointmentService.update(tenantId, args.appointmentId, {
          serviceIds: newServiceIds,
          endAt: newEndAt.toISOString(),
        } as any);

        const updatedServices = newServices.map((s) => ({
          name: s.name,
          durationMin: s.durationMin,
          price: s.price,
        }));

        return JSON.stringify({
          success: true,
          services: updatedServices,
          totalDuration: newTotalDuration,
          newEndAt: newEndAt.format('HH:mm'),
        });
      }

      case 'get_business_hours': {
        const hours = await this.prisma.businessHour.findMany({
          where: { tenantId: tenantId },
        });
        return JSON.stringify(hours);
      }

      case 'get_tenant_faq_info': {
        const faqWhere: any = { tenantId, isActive: true };
        if (args.category) {
          faqWhere.category = args.category;
        }
        const faqInfos = await this.prisma.tenantFaqInfo.findMany({
          where: faqWhere,
          orderBy: [{ category: 'asc' }, { order: 'asc' }],
          select: {
            category: true,
            title: true,
            content: true,
          },
        });
        if (faqInfos.length === 0) {
          return JSON.stringify({
            message:
              'Nenhuma informação cadastrada para esta categoria. Sugira que o cliente entre em contato diretamente com o estabelecimento.',
          });
        }
        return JSON.stringify(faqInfos);
      }

      case 'list_service_packages': {
        const where: any = { tenantId, isActive: true, allowAiSales: true };
        if (args.serviceId) {
          where.services = { some: { serviceId: args.serviceId } };
        }
        const packages = await this.prisma.servicePackage.findMany({
          where,
          include: { services: { include: { service: true } } },
        });
        return JSON.stringify(
          packages.map((p) => {
            const packagePrice = Number(p.price);
            const services = p.services.map((i) => {
              const unitPrice = Number(i.service.price);
              const quantity = i.quantity;
              const pricePerSessionInPackage =
                quantity > 0
                  ? Math.round((packagePrice / quantity) * 100) / 100
                  : 0;
              const savingsPerSession =
                Math.round((unitPrice - pricePerSessionInPackage) * 100) / 100;
              const totalSavings =
                Math.round(savingsPerSession * quantity * 100) / 100;
              const totalWithoutPackage =
                Math.round(unitPrice * quantity * 100) / 100;
              const savingsPercent =
                totalWithoutPackage > 0
                  ? Math.round((totalSavings / totalWithoutPackage) * 100)
                  : 0;

              return {
                name: i.service.name,
                quantity,
                serviceId: i.serviceId,
                unitPrice,
                pricePerSessionInPackage,
                savingsPerSession,
                totalSavings,
                savingsPercent,
              };
            });

            return {
              packageId: p.id,
              name: p.name,
              price: packagePrice,
              description: p.description,
              services,
            };
          }),
        );
      }

      case 'select_payment_method': {
        if (!args.methodId) {
          return JSON.stringify({
            error: 'MISSING_METHOD_ID',
            message: 'Informe o methodId da forma de pagamento.',
          });
        }
        const method = await this.prisma.paymentMethod.findFirst({
          where: { id: args.methodId, isActive: true },
          select: { id: true, name: true },
        });
        if (!method) {
          const available = await this.prisma.paymentMethod.findMany({
            where: { isActive: true },
            select: { id: true, name: true },
          });
          return JSON.stringify({
            error: 'INVALID_METHOD_ID',
            message:
              'Forma de pagamento não encontrada. Use um dos IDs abaixo.',
            availableMethods: available,
          });
        }
        return JSON.stringify({
          success: true,
          methodId: method.id,
          methodName: method.name,
        });
      }

      case 'register_urgent_queue': {
        const client = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
        });
        if (!client) return JSON.stringify({ error: 'CLIENT_NOT_FOUND' });

        const serviceId = args.serviceId || args.state?.selectedServiceIds?.[0];
        if (!serviceId) {
          return JSON.stringify({
            error: 'MISSING_SERVICE_ID',
            message:
              'serviceId é obrigatório para registrar na fila de urgência.',
          });
        }

        const today = brDayjs().startOf('day').toDate();
        const tomorrow = brDayjs().add(1, 'day').startOf('day').toDate();

        // Verificar se já está na fila para o mesmo dia
        const existing = await this.prisma.urgentQueue.findFirst({
          where: {
            tenantId,
            clientId: client.id,
            serviceId,
            status: 'WAITING',
            targetDate: { gte: today },
          },
        });

        if (existing) {
          return JSON.stringify({
            success: true,
            alreadyInQueue: true,
            position: existing.queuePosition,
            message: `O cliente já está na fila de urgência na posição ${existing.queuePosition}.`,
          });
        }

        // Calcular posição na fila (baseada no dia alvo)
        const queueCount = await this.prisma.urgentQueue.count({
          where: {
            tenantId,
            status: 'WAITING',
            targetDate: { gte: today, lt: tomorrow },
          },
        });

        const entry = await this.prisma.urgentQueue.create({
          data: {
            tenantId,
            clientId: client.id,
            serviceId,
            reason: args.reason || 'Urgência não especificada',
            targetDate: today,
            queuePosition: queueCount + 1,
          },
        });

        return JSON.stringify({
          success: true,
          queueId: entry.id,
          position: entry.queuePosition,
          message: `Cliente registrado na fila de urgência (posição ${entry.queuePosition}). Será notificado automaticamente se um horário for liberado por cancelamento.`,
        });
      }

      case 'register_complaint': {
        const client = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
        });
        if (!client) return JSON.stringify({ error: 'CLIENT_NOT_FOUND' });

        const description = (args.description || '').trim();
        if (!description) {
          return JSON.stringify({
            error: 'EMPTY_DESCRIPTION',
            message:
              'A descrição da reclamação não pode ser vazia. Pergunte mais detalhes ao cliente.',
          });
        }

        const complaint = await this.prisma.complaint.create({
          data: {
            tenantId,
            clientId: client.id,
            category: args.category || 'outros',
            description,
          },
        });

        return JSON.stringify({
          success: true,
          complaintId: complaint.id,
          message:
            'Reclamação registrada com sucesso. Informe ao cliente que o feedback foi registrado e será encaminhado à equipe responsável.',
        });
      }

      case 'list_service_categories': {
        const categories = await this.prisma.serviceCategory.findMany({
          where: { tenantId, isActive: true },
          orderBy: [{ order: 'asc' }, { name: 'asc' }],
          include: {
            services: {
              where: {
                service: { isActive: true, deletedAt: null },
              },
              include: {
                service: {
                  select: {
                    id: true,
                    name: true,
                    price: true,
                    description: true,
                  },
                },
              },
              orderBy: { service: { name: 'asc' } },
            },
          },
        });

        const uncategorizedServices = await this.prisma.service.findMany({
          where: {
            tenantId,
            isActive: true,
            deletedAt: null,
            categories: { none: {} },
          },
          select: {
            id: true,
            name: true,
            price: true,
            description: true,
          },
          orderBy: { name: 'asc' },
        });

        const serializedCategories = categories
          .map((c) => {
            const services = c.services.map((link) => link.service);
            return {
              id: c.id,
              name: c.name,
              servicesCount: services.length,
              services: services.map((s) => ({
                id: s.id,
                name: s.name,
                price: s.price,
              })),
            };
          })
          .filter((category) => category.servicesCount > 0);

        if (uncategorizedServices.length > 0 && categories.length > 0) {
          serializedCategories.push({
            id: '__uncategorized__',
            name: 'Outros serviços',
            servicesCount: uncategorizedServices.length,
            services: uncategorizedServices.map((s) => ({
              id: s.id,
              name: s.name,
              price: s.price,
            })),
          });
        }

        return JSON.stringify(serializedCategories);
      }

      case 'get_client_recommendation': {
        const client = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
        });
        if (!client) return JSON.stringify({ recommendation: null });

        const recommendation = await this.prisma.clientRecommendation.findFirst(
          {
            where: { tenantId, clientId: client.id, isActive: true },
            include: { service: true },
            orderBy: { createdAt: 'desc' },
          },
        );

        if (!recommendation) return JSON.stringify({ recommendation: null });

        // Verificar se existe pacote ativo com esse serviço
        const activePackage = await this.prisma.clientPackage.findFirst({
          where: {
            clientId: client.id,
            status: 'ACTIVE',
            items: {
              some: {
                serviceId: recommendation.serviceId,
                remainingSessions: { gt: 0 },
              },
            },
          },
          include: {
            package: true,
            items: {
              where: { serviceId: recommendation.serviceId },
            },
          },
        });

        // Verificar pacotes disponíveis para compra que incluam o serviço
        const availablePackages = await this.prisma.servicePackage.findMany({
          where: {
            tenantId,
            isActive: true,
            deletedAt: null,
            allowAiSales: true,
            services: { some: { serviceId: recommendation.serviceId } },
          },
          include: {
            services: { include: { service: true } },
          },
        });

        return JSON.stringify({
          recommendation: {
            serviceName: recommendation.service.name,
            serviceId: recommendation.serviceId,
            price: recommendation.service.price,
            durationMin: recommendation.service.durationMin,
            notes: recommendation.notes,
          },
          activePackage: activePackage
            ? {
                packageName: activePackage.package.name,
                remainingSessions:
                  activePackage.items[0]?.remainingSessions ?? 0,
              }
            : null,
          availablePackages: availablePackages.map((p) => ({
            id: p.id,
            name: p.name,
            price: p.price,
            services: p.services.map((s) => ({
              name: s.service.name,
              quantity: s.quantity,
            })),
          })),
        });
      }

      case 'get_client_active_packages': {
        const client = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
        });
        if (!client) return JSON.stringify({ packages: [] });

        const packages = await this.prisma.clientPackage.findMany({
          where: {
            clientId: client.id,
            status: 'ACTIVE',
            items: { some: { remainingSessions: { gt: 0 } } },
          },
          include: {
            package: true,
            items: {
              where: { remainingSessions: { gt: 0 } },
              include: { service: true },
            },
          },
        });

        return JSON.stringify({
          packages: packages.map((p) => ({
            packageName: p.package.name,
            services: p.items.map((i) => ({
              serviceId: i.serviceId,
              serviceName: i.service.name,
              remainingSessions: i.remainingSessions,
              totalSessions: i.totalSessions,
            })),
          })),
        });
      }

      case 'buy_package': {
        const client = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
        });
        if (!client) return JSON.stringify({ error: 'CLIENT_NOT_FOUND' });

        if (!client.cpfCnpj) {
          return JSON.stringify({
            error: 'CPF_REQUIRED',
            message:
              'O cliente precisa informar o CPF antes de comprar o pacote. Peça o CPF e chame update_client_cpf primeiro.',
          });
        }

        const packageId = args.packageId;
        if (!packageId) {
          return JSON.stringify({
            error: 'MISSING_PACKAGE_ID',
            message: 'packageId é obrigatório.',
          });
        }

        const pkg = await this.prisma.servicePackage.findFirst({
          where: { id: packageId, tenantId, isActive: true, deletedAt: null },
          include: { services: true },
        });
        if (!pkg) {
          return JSON.stringify({
            error: 'PACKAGE_NOT_FOUND',
            message:
              'Pacote não encontrado. Você usou o packageId correto? Chame list_service_packages para obter o packageId do pacote (campo "packageId", NÃO o "serviceId").',
          });
        }

        try {
          const clientPackage = await this.asaasService.createPackagePayment(
            tenantId,
            client.id,
            packageId,
          );
          return JSON.stringify({
            success: true,
            paymentLink: clientPackage.paymentLink,
            packageName: pkg.name,
            price: pkg.price,
            message: `Link de pagamento gerado. Envie o link ao cliente para efetuar o pagamento.`,
          });
        } catch (error: any) {
          return JSON.stringify({
            error: 'PAYMENT_FAILED',
            message: `Erro ao gerar pagamento: ${error.message}`,
          });
        }
      }

      case 'close_conversation': {
        const client = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
        });
        if (!client) return JSON.stringify({ error: 'CLIENT_NOT_FOUND' });

        const conversation = await this.prisma.conversation.findUnique({
          where: { tenantId_clientPhone: { tenantId, clientPhone } },
        });

        if (conversation) {
          await this.prisma.conversation.update({
            where: { id: conversation.id },
            data: {
              status: 'OPT_OUT',
              closedAt: new Date(),
              closedReason: args.reason || 'Cliente desistiu do atendimento',
            },
          });
        }

        // Limpar estado no Redis para a próxima interação
        await this.redis.del(
          this.aiRuntimeKeys.globalState(tenantId, clientPhone),
        );
        await this.redis.del(this.aiRuntimeKeys.history(tenantId, clientPhone));
        await this.redis.del(
          this.aiRuntimeKeys.legacyGlobalState(tenantId, clientPhone),
        );
        await this.redis.del(
          this.aiRuntimeKeys.legacyHistory(tenantId, clientPhone),
        );

        return JSON.stringify({
          success: true,
          message:
            'Conversa encerrada. Despeça-se do cliente gentilmente e diga que estamos à disposição quando precisar.',
        });
      }

      case 'request_human': {
        const client = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
        });
        if (!client) return JSON.stringify({ error: 'CLIENT_NOT_FOUND' });

        const conversation = await this.prisma.conversation.findUnique({
          where: { tenantId_clientPhone: { tenantId, clientPhone } },
          include: {
            messages: {
              orderBy: { sentAt: 'desc' },
              take: 5,
              select: { content: true, direction: true, sentAt: true },
            },
          },
        });

        if (conversation) {
          await this.prisma.conversation.update({
            where: { id: conversation.id },
            data: {
              status: 'HUMAN',
              closedReason: args.reason || 'Cliente solicitou atendente humano',
            },
          });
        }

        // ── FALLBACK NOTIFICATION: Enviar WhatsApp ao número de fallback do tenant ──
        try {
          const tenant = await this.prisma.tenant.findUnique({
            where: { id: tenantId },
            select: { fallbackPhone: true, name: true },
          });

          if (tenant?.fallbackPhone) {
            const reason = args.reason || 'Solicitação de atendimento humano';
            const lastMessages =
              conversation?.messages
                ?.reverse()
                .map(
                  (m) =>
                    `${m.direction === 'INBOUND' ? '👤 Cliente' : '🤖 IA'}: ${m.content?.substring(0, 100)}`,
                )
                .join('\n') || 'Sem histórico disponível';

            const notification = [
              '🚨 *Solicitação de Atendimento Humano*',
              '',
              `👤 *Cliente:* ${client.name}`,
              `📱 *Telefone:* ${clientPhone}`,
              `📝 *Motivo:* ${reason}`,
              '',
              '💬 *Últimas mensagens:*',
              lastMessages,
              '',
              `🕐 *Horário:* ${brDayjs().format('DD/MM/YYYY [às] HH:mm')}`,
            ].join('\n');

            await this.whatsappService.sendText(
              tenant.fallbackPhone,
              notification,
              tenantId,
            );
            this.logger.log(
              `[FallbackNotification] Sent to ${tenant.fallbackPhone} for tenant ${tenantId}`,
            );
          }
        } catch (err: any) {
          this.logger.error(
            `[FallbackNotification] Failed to notify fallback phone: ${err.message}`,
          );
        }

        return JSON.stringify({
          success: true,
          message:
            'Atendimento transferido para um atendente humano. Informe o cliente que um atendente será notificado e entrará em contato em breve. Peça para aguardar.',
        });
      }

      case 'get_client_appointments': {
        const gcaClient = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
          select: { id: true },
        });
        if (!gcaClient)
          return JSON.stringify({
            appointments: [],
            message: 'Cliente não encontrado.',
          });

        const statusFilter =
          args.status === 'all'
            ? {}
            : {
                status: { in: ['SCHEDULED', 'CONFIRMED'] as any },
                startAt: { gte: new Date() },
              };

        const appointments = await this.prisma.appointment.findMany({
          where: { tenantId, clientId: gcaClient.id, ...statusFilter },
          include: {
            services: { include: { service: true } },
            professional: true,
          },
          orderBy: { startAt: 'asc' },
          take: 10,
        });

        return JSON.stringify({
          appointments: appointments.map((a) => ({
            appointmentCode: a.code,
            appointmentId: a.id,
            status: a.status,
            date: brDayjs(a.startAt).format('YYYY-MM-DD'),
            time: brDayjs(a.startAt).format('HH:mm'),
            dayOfWeek: brDayjs(a.startAt).format('dddd'),
            professional: a.professional?.name || 'N/A',
            services: a.services.map((s) => ({
              name: s.service.name,
              price: Number(s.service.price),
              durationMin: s.service.durationMin,
            })),
          })),
        });
      }

      // ── ADMIN TOOLS (Professional via WhatsApp) ──────────────────────

      case 'admin_list_appointments': {
        const professionalId = args.professionalId;
        if (!professionalId) {
          return JSON.stringify({ error: 'MISSING_PROFESSIONAL_ID' });
        }

        const whereClause: any = {
          tenantId,
          professionalId,
        };

        if (args.date) {
          const day = brDayjs(args.date);
          whereClause.startAt = {
            gte: day.startOf('day').toDate(),
            lte: day.endOf('day').toDate(),
          };
        } else if (args.status !== 'all') {
          whereClause.status = { in: ['SCHEDULED', 'CONFIRMED'] };
          whereClause.startAt = { gte: new Date() };
        }

        const appointments = await this.prisma.appointment.findMany({
          where: whereClause,
          include: {
            client: { select: { name: true, phone: true } },
            services: {
              include: { service: { select: { name: true, price: true } } },
            },
          },
          orderBy: { startAt: 'asc' },
          take: 15,
        });

        return JSON.stringify({
          appointments: appointments.map((a) => ({
            id: a.id,
            code: a.code,
            status: a.status,
            startAt: brDayjs(a.startAt).format('DD/MM/YYYY HH:mm'),
            endAt: brDayjs(a.endAt).format('DD/MM/YYYY HH:mm'),
            clientName: a.client?.name,
            clientPhone: a.client?.phone,
            services: a.services?.map((s) => s.service?.name).filter(Boolean),
          })),
          total: appointments.length,
        });
      }

      case 'admin_cancel_appointment': {
        const professionalId = args.professionalId;
        if (!professionalId) {
          return JSON.stringify({ error: 'MISSING_PROFESSIONAL_ID' });
        }

        if (!args.reason) {
          return JSON.stringify({
            error: 'MISSING_REASON',
            message:
              'O motivo do cancelamento é obrigatório. Pergunte ao profissional o motivo antes de cancelar.',
          });
        }

        const cancelInclude = {
          client: { select: { name: true, phone: true } },
          professional: { select: { name: true } },
          services: {
            include: { service: { select: { id: true, name: true } } },
          },
        };

        let appt = await this.prisma.appointment.findFirst({
          where: { id: args.appointmentId, tenantId, professionalId },
          include: cancelInclude,
        });

        // Fallback: se não achou por id, tentar por code (LLM pode passar AG-XXXX no appointmentId)
        if (!appt) {
          appt = await this.prisma.appointment.findFirst({
            where: { code: args.appointmentId, tenantId, professionalId },
            include: cancelInclude,
          });
        }

        if (!appt) {
          return JSON.stringify({
            error: 'NOT_FOUND',
            message:
              'Agendamento não encontrado ou não pertence a este profissional.',
          });
        }

        if (appt.status === 'CANCELLED') {
          return JSON.stringify({
            error: 'ALREADY_CANCELLED',
            message: 'Este agendamento já está cancelado.',
          });
        }

        const cancelReason = `Cancelado pelo profissional: ${args.reason}`;

        await this.prisma.appointment.update({
          where: { id: appt.id },
          data: {
            status: 'CANCELLED',
            notes: cancelReason,
          },
        });

        // Notificar cliente via WhatsApp sobre o cancelamento e oferecer reagendamento
        if (appt.client?.phone) {
          const serviceNames =
            appt.services
              ?.map((s) => s.service?.name)
              .filter(Boolean)
              .join(', ') || 'serviço';
          const apptDate = brDayjs(appt.startAt).format(
            'DD/MM/YYYY [às] HH:mm',
          );
          const profName = appt.professional?.name || 'O profissional';

          // Humanizar motivo do cancelamento — não exibir texto cru do profissional
          const humanizedReason = this.humanizeCancelReason(
            args.reason,
            profName,
          );

          const clientMessage =
            `Olá ${appt.client.name || ''}! 📋\n\n` +
            `Seu agendamento de *${serviceNames}* do dia *${apptDate}* precisou ser alterado.\n\n` +
            `${humanizedReason}\n\n` +
            `Gostaria de reagendar para outro dia/horário? Posso verificar a disponibilidade pra você! 😊`;

          try {
            await this.whatsappService.sendText(
              appt.client.phone,
              clientMessage,
              tenantId,
            );

            // Preparar conversa do cliente para reagendamento
            const clientPhone = appt.client.phone;
            await this.prisma.conversation.updateMany({
              where: { tenantId, clientPhone },
              data: {
                status: 'BOT',
                closedAt: null,
                closedReason: null,
                pipelineState: 'GATHERING',
                lastMessageAt: new Date(),
              },
            });

            // Pré-configurar Redis para guiar o reagendamento
            const globalStateKey = this.aiRuntimeKeys.globalState(
              tenantId,
              clientPhone,
            );
            const historyKey = this.aiRuntimeKeys.history(
              tenantId,
              clientPhone,
            );
            const legacyGlobalStateKey = this.aiRuntimeKeys.legacyGlobalState(
              tenantId,
              clientPhone,
            );
            const legacyHistoryKey = this.aiRuntimeKeys.legacyHistory(
              tenantId,
              clientPhone,
            );

            // Resolver serviceIds reais do appointment cancelado
            const cancelledServiceIds =
              appt.services
                ?.map((s: any) => s.service?.id || s.serviceId)
                .filter(Boolean) || [];

            const globalState = {
              activeIntent: 'NEW_SALES',
              machinesState: {
                NEW_SALES: {
                  pipelineState: 'GATHERING',
                  selectedServiceIds: cancelledServiceIds,
                  packageChecked: true,
                  packageCheckPending: false,
                  cancelledContext: {
                    serviceNames,
                    professionalName: profName,
                    originalDate: apptDate,
                  },
                },
              },
              lastInteractionAt: new Date().toISOString(),
            };
            await this.redis.set(
              globalStateKey,
              JSON.stringify(globalState),
              86400,
            );
            await this.redis.set(
              legacyGlobalStateKey,
              JSON.stringify(globalState),
              86400,
            );

            // Limpar histórico antigo e criar fresh com apenas a notificação
            await this.redis.del(historyKey);
            const freshHistory = [
              { role: 'assistant', content: clientMessage },
            ];
            await this.redis.set(
              historyKey,
              JSON.stringify(freshHistory),
              86400,
            );
            await this.redis.set(
              legacyHistoryKey,
              JSON.stringify(freshHistory),
              86400,
            );
          } catch (err: any) {
            this.logger.error(
              `[admin_cancel] Falha ao notificar cliente ${appt.client.phone}: ${err.message}`,
            );
          }
        }

        return JSON.stringify({
          success: true,
          message: `Agendamento cancelado com sucesso. ${appt.client?.phone ? 'O cliente foi notificado via WhatsApp.' : 'Cliente sem telefone cadastrado — não foi possível notificar.'}`,
        });
      }

      case 'admin_reschedule_appointment': {
        const professionalId = args.professionalId;
        if (!professionalId) {
          return JSON.stringify({ error: 'MISSING_PROFESSIONAL_ID' });
        }

        let appt = await this.prisma.appointment.findFirst({
          where: {
            id: args.appointmentId,
            tenantId,
            professionalId,
            status: { in: ['SCHEDULED', 'CONFIRMED'] },
          },
        });

        // Fallback: tentar por code quando LLM passa AG-XXXX
        if (!appt) {
          appt = await this.prisma.appointment.findFirst({
            where: {
              code: args.appointmentId,
              tenantId,
              professionalId,
              status: { in: ['SCHEDULED', 'CONFIRMED'] },
            },
          });
        }

        if (!appt) {
          return JSON.stringify({
            error: 'NOT_FOUND',
            message:
              'Agendamento não encontrado, não pertence a este profissional ou já foi cancelado/concluído.',
          });
        }

        const newStart = brDayjs(args.newDatetime);
        if (!newStart.isValid()) {
          return JSON.stringify({
            error: 'INVALID_DATE',
            message: 'Data/hora inválida. Use formato ISO 8601.',
          });
        }

        const durationMin =
          brDayjs(appt.endAt).diff(brDayjs(appt.startAt), 'minute') || 60;
        const newEnd = newStart.add(durationMin, 'minute');

        await this.prisma.appointment.update({
          where: { id: appt.id },
          data: {
            startAt: newStart.toDate(),
            endAt: newEnd.toDate(),
          },
        });

        return JSON.stringify({
          success: true,
          message: `Agendamento reagendado para ${newStart.format('DD/MM/YYYY [às] HH:mm')}.`,
        });
      }

      case 'admin_block_schedule': {
        const professionalId = args.professionalId;
        if (!professionalId) {
          return JSON.stringify({ error: 'MISSING_PROFESSIONAL_ID' });
        }

        const startAt = brDayjs(args.startAt);
        const endAt = brDayjs(args.endAt);

        if (!startAt.isValid() || !endAt.isValid()) {
          return JSON.stringify({
            error: 'INVALID_DATE',
            message: 'Data/hora inválida. Use formato ISO 8601.',
          });
        }

        if (endAt.isBefore(startAt)) {
          return JSON.stringify({
            error: 'INVALID_RANGE',
            message: 'A data de fim deve ser após a data de início.',
          });
        }

        const block = await this.prisma.scheduleBlock.create({
          data: {
            tenantId,
            professionalId,
            startAt: startAt.toDate(),
            endAt: endAt.toDate(),
            reason: args.reason || null,
          },
        });

        return JSON.stringify({
          success: true,
          blockId: block.id,
          message: `Agenda bloqueada de ${startAt.format('DD/MM/YYYY HH:mm')} até ${endAt.format('DD/MM/YYYY HH:mm')}${args.reason ? ` — ${args.reason}` : ''}.`,
        });
      }

      case 'admin_list_schedule_blocks': {
        const professionalId = args.professionalId;
        if (!professionalId) {
          return JSON.stringify({ error: 'MISSING_PROFESSIONAL_ID' });
        }

        const startDate = args.startDate
          ? brDayjs(args.startDate).startOf('day')
          : brDayjs().startOf('day');
        const endDate = args.endDate
          ? brDayjs(args.endDate).endOf('day')
          : brDayjs().add(30, 'day').endOf('day');

        const blocks = await this.prisma.scheduleBlock.findMany({
          where: {
            tenantId,
            professionalId,
            startAt: { gte: startDate.toDate() },
            endAt: { lte: endDate.toDate() },
          },
          orderBy: { startAt: 'asc' },
        });

        return JSON.stringify({
          blocks: blocks.map((b) => ({
            id: b.id,
            startAt: b.startAt,
            endAt: b.endAt,
            reason: b.reason,
          })),
          total: blocks.length,
        });
      }

      case 'admin_remove_schedule_block': {
        const professionalId = args.professionalId;
        if (!professionalId) {
          return JSON.stringify({ error: 'MISSING_PROFESSIONAL_ID' });
        }

        const block = await this.prisma.scheduleBlock.findFirst({
          where: { id: args.blockId, tenantId, professionalId },
        });

        if (!block) {
          return JSON.stringify({
            error: 'NOT_FOUND',
            message:
              'Bloqueio não encontrado ou não pertence a este profissional.',
          });
        }

        await this.prisma.scheduleBlock.delete({ where: { id: args.blockId } });

        return JSON.stringify({
          success: true,
          message: 'Bloqueio removido com sucesso.',
        });
      }

      case 'check_subscription_balance': {
        const client = await this.prisma.client.findFirst({
          where: { tenantId, phone: clientPhone },
        });
        if (!client) return JSON.stringify({ subscriptions: [] });

        const subscriptions = await this.prisma.clientSubscription.findMany({
          where: {
            tenantId,
            clientId: client.id,
            status: 'ACTIVE',
          },
          include: {
            plan: { include: { items: { include: { service: true } } } },
          },
        });

        if (subscriptions.length === 0) {
          return JSON.stringify({
            subscriptions: [],
            hasActiveSubscription: false,
          });
        }

        const currentMonth = new Date();
        currentMonth.setDate(1);
        currentMonth.setHours(0, 0, 0, 0);

        const result = await Promise.all(
          subscriptions.map(async (sub) => {
            const usageCounts = await this.prisma.subscriptionUsage.groupBy({
              by: ['serviceId'],
              where: {
                clientSubscriptionId: sub.id,
                usedAt: { gte: currentMonth },
              },
              _count: true,
            });

            const usageMap = new Map(
              usageCounts.map((u) => [u.serviceId, u._count]),
            );

            return {
              planName: sub.plan.name,
              subscriptionId: sub.id,
              isUnlimited: sub.plan.isUnlimited,
              services: sub.plan.items.map((item) => ({
                serviceId: item.serviceId,
                serviceName: item.service.name,
                sessionsPerMonth: sub.plan.isUnlimited
                  ? null
                  : item.sessionsPerMonth,
                usedThisMonth: usageMap.get(item.serviceId) || 0,
                remaining: sub.plan.isUnlimited
                  ? null
                  : (item.sessionsPerMonth || 0) -
                    (usageMap.get(item.serviceId) || 0),
              })),
            };
          }),
        );

        return JSON.stringify({
          subscriptions: result,
          hasActiveSubscription: true,
        });
      }

      default:
        return JSON.stringify({ error: 'TOOL_NOT_FOUND' });
    }
  }

  /**
   * Humaniza o motivo de cancelamento do profissional para exibição ao cliente.
   * Transforma textos curtos/diretos em frases empáticas e contextualizadas.
   */
  private humanizeCancelReason(reason: string, profName: string): string {
    const lower = reason.toLowerCase().trim();

    if (/imprevisto|emergencia|emerg[eê]ncia/.test(lower)) {
      return `Infelizmente, ${profName} teve um imprevisto e não poderá realizar o atendimento nessa data. Pedimos desculpas! 🙏`;
    }
    if (/doente|doença|saude|sa[uú]de|mal|febre|gripe/.test(lower)) {
      return `Infelizmente, ${profName} não está se sentindo bem e precisou cancelar o atendimento. Esperamos que melhore logo! 🙏`;
    }
    if (/viag|viagem|fora|ausente|aus[eê]ncia/.test(lower)) {
      return `${profName} precisou se ausentar e não poderá realizar o atendimento nessa data. Pedimos desculpas pelo transtorno! 🙏`;
    }
    if (/agenda|lotad|horario|hor[aá]rio|conflito/.test(lower)) {
      return `Houve uma alteração na agenda de ${profName} e infelizmente o horário não está mais disponível. Pedimos desculpas! 🙏`;
    }
    // Fallback genérico — contextualiza qualquer motivo
    return `Infelizmente, ${profName} precisou cancelar o atendimento. Pedimos sinceras desculpas pelo inconveniente! 🙏`;
  }

  private async buildBookingFailureUserMessage(
    tenantId: string,
    introMessage: string,
  ): Promise<string> {
    const bookingLink = await this.buildPublicBookingLink(tenantId);
    if (!bookingLink) {
      return `${introMessage} Por favor, tente novamente em instantes.`;
    }

    return `${introMessage} Para agilizar, você pode concluir pelo link de autoagendamento: ${bookingLink}`;
  }

  private async buildPublicBookingLink(
    tenantId: string,
  ): Promise<string | null> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { slug: true },
    });

    if (!tenant?.slug) return null;

    const frontendUrl = (process.env.FRONTEND_URL || '').trim();
    const appUrl = (process.env.APP_URL || '').trim();
    let baseUrl = frontendUrl;

    if (!baseUrl && appUrl) {
      baseUrl = appUrl.replace(/\/api\/?$/i, '');
    }

    if (!baseUrl) {
      return `/agendar/${tenant.slug}`;
    }

    return `${baseUrl.replace(/\/+$/, '')}/agendar/${tenant.slug}`;
  }

  private hasEffectiveOpenHours(
    professional: { businessHours?: { isOpen: boolean }[] },
    hasGlobalOpenHours: boolean,
  ): boolean {
    const specificHours = professional.businessHours || [];
    if (specificHours.length > 0) {
      return specificHours.some((bh) => bh.isOpen);
    }
    return hasGlobalOpenHours;
  }

  private async getBookableProfessionalIds(
    tenantId: string,
    serviceIds?: string[],
  ): Promise<string[]> {
    const professionals = await this.getBookableProfessionals(
      tenantId,
      serviceIds,
    );
    return professionals.map((p) => p.id);
  }

  private async getBookableProfessionals(
    tenantId: string,
    serviceIds?: string[],
  ): Promise<
    {
      id: string;
      name: string;
      sex: string | null;
      description: string | null;
      businessHours: { isOpen: boolean }[];
    }[]
  > {
    const globalOpenHours = await this.prisma.businessHour.findMany({
      where: {
        tenantId,
        professionalId: null,
        isOpen: true,
      },
      select: { id: true },
      take: 1,
    });

    const hasGlobalOpenHours = globalOpenHours.length > 0;

    const professionals = await this.prisma.professional.findMany({
      where: {
        tenantId,
        isActive: true,
        deletedAt: null,
        services: {
          some: {
            service: {
              tenantId,
              isActive: true,
              deletedAt: null,
              ...(serviceIds?.length ? { id: { in: serviceIds } } : {}),
            },
          },
        },
      },
      select: {
        id: true,
        name: true,
        sex: true,
        description: true,
        businessHours: {
          select: { isOpen: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    return professionals.filter((prof) =>
      this.hasEffectiveOpenHours(prof, hasGlobalOpenHours),
    );
  }
}
