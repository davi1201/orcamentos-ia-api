// src/ai-agent/ai-prompt-builder.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { brDayjs } from '../common/utils/date';
import { PipelineState } from '@prisma/client';
import { PipelineManagerService } from './pipeline-manager.service';
import { BusinessProfileResolver } from './profiles/business-profile.resolver';
import { getSalesStageToolNames } from './contracts/sales-stage-tools.contract';
import {
  isReturningClientAnswer,
  extractFirstTimeAnswer,
} from './utils/first-time-answer.util';
import { BusinessProfile } from './types/agent.types';
import { buildFirstTimeQuestion } from './prompt-sections/prompt-helpers';

const DIVIDER =
  '================================================================================';

/** Dados resolvidos passados para todos os builders de seção (Parameter Object). */
export interface PromptBuildContext {
  tenant: any;
  aiConfig: any;
  profile: BusinessProfile;
  stage?: PipelineState;
  clientPhone: string;
  client?: any;
  nameKnown: boolean;
  isGreeting: boolean;
  profCount?: number;
  evaluationService?: {
    id: string;
    name: string;
    price: number;
    description?: string;
  };
  selectedServiceIds?: string[];
  selectedServiceDetails?: {
    id: string;
    name: string;
    price: any;
    durationMin: number;
  }[];
  selectedCategoryId?: string;
  selectedCategoryName?: string;
  selectedProfessionalId?: string;
  availableProfessionals?: {
    id: string;
    name: string;
    sex?: string | null;
    description?: string | null;
  }[];
  upcomingAppointments?: any[];
  acceptedMandatoryService?: boolean;
  selectedDate?: string;
  selectedPeriod?: string;
  selectedTime?: string;
  hasConfirmedSummary?: boolean;
  hasUpcoming?: boolean;
  nextAppointment?: any;
  isThirdParty?: boolean;
  attendeeName?: string;
  attendeePhone?: string;
  hasCategories?: boolean;
  recommendation?: {
    serviceName: string;
    serviceId: string;
    professionalName?: string;
    professionalSex?: string | null;
    notes?: string;
  } | null;
  hasActivePackageForRecommendation?: boolean;
  hasActivePackageForService?: boolean;
  lastProfessionalForService?: {
    id: string;
    name: string;
    sex?: string | null;
  } | null;
  selectedPaymentMethodId?: string;
  selectedPaymentMethodName?: string;
  paymentMethods?: { id: string; name: string }[];
  extractedIntent?: {
    service?: { id: string; name: string; confidence: number };
    professional?: { id: string; name: string; confidence: number };
    date?: string;
    period?: string;
    time?: string;
  };
  availablePeriods?: string[]; // ex: ['manhã', 'tarde'] — gerado a partir dos business hours
}

@Injectable()
export class AiPromptBuilderService {
  private readonly logger = new Logger(AiPromptBuilderService.name);

  constructor(
    protected readonly prisma: PrismaService,
    protected readonly redis: RedisService,
    protected readonly pipelineManager: PipelineManagerService,
    protected readonly profileResolver: BusinessProfileResolver,
  ) {}

  // ─── Entry points ─────────────────────────────────────────────────────────

  /** Prompt para Vendas (SalesMachine) */
  async buildSystemPrompt(
    tenantId: string,
    clientPhone: string,
    state: any,
    client?: any,
    pipelineState: PipelineState = PipelineState.GATHERING,
    profCount = 1,
    availableProfessionals: {
      id: string;
      name: string;
      sex?: string | null;
      description?: string | null;
    }[] = [],
  ): Promise<string> {
    const { tenant, aiConfig } = await this.resolveTenantConfig(tenantId);
    const profile = this.profileResolver.resolve(tenant);

    if (!client || !client.answers) {
      client = await this.resolveClient(clientPhone, tenantId);
    }

    const ctx: PromptBuildContext = {
      tenant,
      aiConfig,
      profile,
      stage: pipelineState,
      clientPhone,
      client,
      nameKnown: this.pipelineManager.hasValidName(client),
      isGreeting: !state?.greeted,
      profCount,
      evaluationService: await this.resolveEvaluationService(
        pipelineState,
        tenant,
        tenantId,
        clientPhone,
        state,
      ),
      selectedServiceIds: state?.selectedServiceIds,
      selectedServiceDetails: await this.resolveSelectedServiceDetails(
        tenantId,
        state?.selectedServiceIds,
      ),
      selectedCategoryId: state?.selectedCategoryId,
      selectedCategoryName: state?.selectedCategoryName,
      selectedProfessionalId: state?.selectedProfessionalId,
      availableProfessionals,
      acceptedMandatoryService: !!state?.acceptedMandatoryService,
      selectedDate: state?.selectedDate,
      selectedPeriod: state?.selectedPeriod,
      selectedTime: state?.selectedTime,
      hasConfirmedSummary: !!state?.hasConfirmedSummary,
      isThirdParty: !!state?.isThirdParty,
      attendeeName: state?.attendeeName,
      attendeePhone: state?.attendeePhone,
      selectedPaymentMethodId: state?.selectedPaymentMethodId,
      selectedPaymentMethodName: state?.selectedPaymentMethodName,
      ...(pipelineState === PipelineState.PRESENTING
        ? await this.resolveRecommendationContext(tenantId, clientPhone)
        : {}),
    };

    // Resolve payment methods for BOOKING stage
    if (pipelineState === PipelineState.BOOKING) {
      const methods = await this.prisma.paymentMethod.findMany({
        where: { isActive: true },
        select: { id: true, name: true },
      });
      ctx.paymentMethods = methods;

      // Resolve periods using selected professional (or sole available one)
      const periodProfessionalId =
        state?.selectedProfessionalId ||
        (availableProfessionals.length === 1
          ? availableProfessionals[0].id
          : undefined);
      ctx.availablePeriods = await this.resolveAvailablePeriods(
        tenantId,
        periodProfessionalId,
      );
    }

    // Resolve active package for BOOKING stage
    if (
      pipelineState === PipelineState.BOOKING &&
      state?.selectedServiceIds?.length
    ) {
      const cli = await this.prisma.client.findFirst({
        where: { tenantId, phone: clientPhone },
        select: { id: true },
      });
      if (cli) {
        const activePkg = await this.prisma.clientPackage.findFirst({
          where: {
            clientId: cli.id,
            status: 'ACTIVE',
            items: {
              some: {
                serviceId: { in: state.selectedServiceIds },
                remainingSessions: { gt: 0 },
              },
            },
          },
        });
        ctx.hasActivePackageForService = !!activePkg;

        // Resolve last professional for returning clients (multi-prof scenario)
        if (
          availableProfessionals.length > 1 &&
          !state?.selectedProfessionalId
        ) {
          const lastAppt = await this.prisma.appointment.findFirst({
            where: {
              tenantId,
              clientId: cli.id,
              status: 'COMPLETED',
              services: {
                some: { serviceId: { in: state.selectedServiceIds } },
              },
            },
            include: {
              professional: { select: { id: true, name: true, sex: true } },
            },
            orderBy: { startAt: 'desc' },
          });
          if (lastAppt?.professional) {
            // Only suggest if the professional is still active and available for the service
            const isStillAvailable = availableProfessionals.some(
              (p) => p.id === lastAppt.professional.id,
            );
            if (isStillAvailable) {
              ctx.lastProfessionalForService = lastAppt.professional;
            }
          }
        }
      }
    }

    const sections = [
      // Camada 1: IDENTIDADE + AÇÃO (gpt-4o-mini foca mais no início do prompt)
      this.buildIdentity(ctx),
      this.buildImmediateInstruction(ctx),
      this.buildDateTime(),
      this.buildClientInfo(ctx),
    ];

    // Saudação obrigatória — aplica a TODOS os estágios do sales pipeline
    if (ctx.isGreeting) {
      sections.push(this.buildSalesGreeting(ctx));
    }

    // Contexto de reagendamento pós-cancelamento pelo profissional
    if (state?.cancelledContext) {
      const cc = state.cancelledContext;
      const hasServiceIds = state?.selectedServiceIds?.length > 0;
      sections.push(
        this.wrapSection(
          'CONTEXTO: REAGENDAMENTO PÓS-CANCELAMENTO',
          [
            `O agendamento anterior do cliente foi CANCELADO pelo profissional.`,
            `  Serviço cancelado : ${cc.serviceNames}`,
            `  Profissional      : ${cc.professionalName}`,
            `  Data original     : ${cc.originalDate}`,
            '',
            'INSTRUÇÃO: O cliente está respondendo à notificação de cancelamento.',
            '- Seja empático sobre o cancelamento e proativo em ajudar.',
            '- NÃO exiba o motivo do cancelamento novamente (já foi informado na notificação).',
            hasServiceIds
              ? '- O serviço já está selecionado — NÃO pergunte novamente qual serviço. NÃO chame list_services.'
              : '- Pergunte apenas qual serviço o cliente deseja.',
            '- Se o cliente informar uma data/horário, use get_available_slots para verificar disponibilidade e depois create_appointment para confirmar.',
            '- Se os dados do cliente (nome, etc.) já estão coletados, prossiga com o agendamento sem reabrir coleta.',
            '- Conduza o fluxo de forma natural e fluida, sem mencionar etapas ou processos internos.',
          ].join('\n'),
        ),
      );
    }

    // Camada 2: ESTADO e FLUXO baseados no Pipeline
    switch (pipelineState) {
      case PipelineState.GATHERING:
        sections.push(this.buildGatheringState(ctx));
        sections.push(this.buildGatheringFlow(ctx));
        break;
      case PipelineState.QUALIFYING:
        sections.push(this.buildQualifyingState(ctx));
        sections.push(this.buildQualifyingFlow(ctx));
        break;
      case PipelineState.EDUCATING:
        // Auto-avançado pelo pipeline — não deve chegar aqui
        break;
      case PipelineState.PRESENTING:
        sections.push(this.buildPresentingState(ctx));
        sections.push(this.buildPresentingFlow(ctx));
        break;
      case PipelineState.BOOKING:
        sections.push(this.buildBookingState(ctx));
        sections.push(this.buildBookingFlow(ctx));
        sections.push(this.buildBookingDeviationRules(ctx));
        sections.push(this.buildComplaintHandling(ctx));
        break;
    }

    // Camada 3: FERRAMENTAS
    sections.push(this.buildAvailableTools(ctx));

    // Camada 4: REGRAS (baixa prioridade, fim do prompt)
    sections.push(this.buildConversationStyle(ctx));
    sections.push(this.buildFormattingRules());
    sections.push(this.buildEstablishmentInfo(ctx));

    return this.assemblePrompt(sections);
  }

  /** Prompt para Gestão (ManagementMachine) */
  async buildManagementPrompt(
    tenantId: string,
    clientPhone: string,
    client: any,
    upcomingAppointments: any[],
    state: any,
  ): Promise<string> {
    const { tenant, aiConfig } = await this.resolveTenantConfig(tenantId);
    const profile = this.profileResolver.resolve(tenant);

    if (!client || !client.answers) {
      client = await this.resolveClient(clientPhone, tenantId);
    }

    const ctx: PromptBuildContext = {
      tenant,
      aiConfig,
      profile,
      clientPhone,
      client,
      nameKnown: this.pipelineManager.hasValidName(client),
      isGreeting: !state?.greeted,
      upcomingAppointments,
    };

    return this.assemblePrompt([
      // Camada 1: IDENTIDADE + AÇÃO
      this.buildIdentity(ctx),
      this.buildManagementInstruction(),
      this.buildDateTime(),
      this.buildClientInfo(ctx),
      this.buildCurrentAppointments(ctx),
      // Camada 2: FLUXO
      this.buildManagementFlow(ctx),
      this.buildComplaintHandling(ctx),
      // Camada 3: FERRAMENTAS
      this.buildManagementTools(),
      // Camada 4: REGRAS
      this.buildConversationStyle(ctx),
      this.buildFormattingRules(),
      this.buildEstablishmentInfo(ctx),
    ]);
  }

  /** Prompt para FAQ (FaqMachine) */
  async buildFaqPrompt(
    tenantId: string,
    clientPhone: string,
    client: any,
    hasUpcoming: boolean,
    nextAppointment: any,
    state: any,
  ): Promise<string> {
    const { tenant, aiConfig } = await this.resolveTenantConfig(tenantId);
    const profile = this.profileResolver.resolve(tenant);

    if (!client || !client.answers) {
      client = await this.resolveClient(clientPhone, tenantId);
    }

    const ctx: PromptBuildContext = {
      tenant,
      aiConfig,
      profile,
      clientPhone,
      client,
      nameKnown: this.pipelineManager.hasValidName(client),
      isGreeting: !state?.greeted,
      hasUpcoming,
      nextAppointment,
    };

    return this.assemblePrompt([
      // Camada 1: IDENTIDADE + AÇÃO
      this.buildIdentity(ctx),
      this.buildFaqInstruction(),
      this.buildDateTime(),
      this.buildClientInfo(ctx),
      // Camada 2: ESTADO + FLUXO
      this.buildFaqState(ctx),
      this.buildComplaintHandling(ctx),
      // Camada 3: FERRAMENTAS
      this.buildFaqTools(),
      // Camada 4: REGRAS
      this.buildConversationStyle(ctx),
      this.buildFormattingRules(),
      this.buildEstablishmentInfo(ctx),
    ]);
  }

  // ─── Data resolution ──────────────────────────────────────────────────────

  protected async resolveTenantConfig(
    tenantId: string,
  ): Promise<{ tenant: any; aiConfig: any }> {
    const cacheKey = `cache:tenant_full_config:${tenantId}`;
    let raw = await this.redis.get(cacheKey);

    if (!raw) {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        include: {
          businessType: { include: { category: true } },
          aiConfig: { include: { questions: { orderBy: { order: 'asc' } } } },
        },
      });
      if (!tenant) throw new Error('Tenant não encontrado');

      if (!tenant.aiConfig) {
        tenant.aiConfig = await this.prisma.aiConfig.create({
          data: { tenantId },
          include: { questions: true },
        });
      }

      raw = JSON.stringify(tenant);
      await this.redis.set(cacheKey, raw, 300);
    }

    const tenant = JSON.parse(raw);
    return { tenant, aiConfig: tenant.aiConfig };
  }

  protected async resolveClient(
    clientPhone: string,
    tenantId: string,
  ): Promise<any> {
    return this.prisma.client.findFirst({
      where: { tenantId, phone: clientPhone },
      include: { answers: true },
    });
  }

  protected async resolveEvaluationService(
    stage: PipelineState,
    tenant: any,
    tenantId: string,
    clientPhone: string,
    state: any,
  ): Promise<
    | { id: string; name: string; price: number; description?: string }
    | undefined
  > {
    const isRequired =
      tenant.newClientPolicy === 'EVALUATION_REQUIRED' ||
      tenant.aiConfig?.requireEntryLevel === true;

    if (stage !== PipelineState.PRESENTING || !isRequired) {
      return undefined;
    }

    const isNewClient = await (async () => {
      if (clientPhone.startsWith('sim:') && state.collectedData) return true;
      const client = await this.prisma.client.findUnique({
        where: { tenantId_phone: { tenantId, phone: clientPhone } },
        select: { totalVisits: true, id: true },
      });

      if ((client?.totalVisits ?? 0) > 0) return false;

      // Também verificar se o cliente respondeu "já sou cliente" na triagem
      if (client?.id) {
        const firstTimeAnswer = await this.prisma.clientAnswer.findFirst({
          where: {
            clientId: client.id,
            questionId: 'system_first_time',
          },
          select: { answer: true },
        });
        if (
          firstTimeAnswer?.answer &&
          isReturningClientAnswer(firstTimeAnswer.answer)
        ) {
          return false;
        }
      }
      return true;
    })();

    if (!isNewClient) return undefined;

    const evalService = await this.prisma.service.findFirst({
      where: { tenantId, isEntryLevel: true, isActive: true, deletedAt: null },
    });

    return evalService
      ? {
          id: evalService.id,
          name: evalService.name,
          price: Number(evalService.price),
          description: evalService.description || undefined,
        }
      : undefined;
  }

  protected async resolveSelectedServiceDetails(
    tenantId: string,
    selectedServiceIds?: string[],
  ): Promise<{ id: string; name: string; price: any; durationMin: number }[]> {
    if (!selectedServiceIds || selectedServiceIds.length === 0) return [];
    const services = await this.prisma.service.findMany({
      where: {
        tenantId,
        id: { in: selectedServiceIds },
        isActive: true,
        deletedAt: null,
      },
      select: { id: true, name: true, price: true, durationMin: true },
    });
    return services;
  }

  protected async resolveAllServices(
    tenantId: string,
  ): Promise<{ id: string; name: string; price: any; durationMin: number }[]> {
    return this.prisma.service.findMany({
      where: { tenantId, isActive: true, deletedAt: null },
      select: { id: true, name: true, price: true, durationMin: true },
    });
  }

  /**
   * Resolve os períodos disponíveis (manhã/tarde/noite).
   * Quando há profissional definido, aplica precedência por dia:
   * 1) horário específico do profissional
   * 2) horário global do tenant (professionalId = null)
   */
  protected async resolveAvailablePeriods(
    tenantId: string,
    professionalId?: string,
  ): Promise<string[]> {
    const where = professionalId
      ? {
          tenantId,
          isOpen: true,
          OR: [{ professionalId }, { professionalId: null }],
        }
      : {
          tenantId,
          isOpen: true,
          professionalId: null,
        };

    const hours = await this.prisma.businessHour.findMany({
      where,
      select: {
        dayOfWeek: true,
        professionalId: true,
        openTime: true,
        closeTime: true,
      },
      orderBy: [{ dayOfWeek: 'asc' }, { professionalId: 'desc' }],
    });

    if (!hours.length) return ['manhã', 'tarde'];

    let effectiveHours = hours;

    if (professionalId) {
      const byDay = new Map<number, typeof hours>();
      for (const hour of hours) {
        const list = byDay.get(hour.dayOfWeek) || [];
        list.push(hour);
        byDay.set(hour.dayOfWeek, list);
      }

      const picked: typeof hours = [];
      for (const daily of byDay.values()) {
        const professionalSpecific = daily.filter(
          (h) => h.professionalId === professionalId,
        );
        if (professionalSpecific.length > 0) {
          picked.push(...professionalSpecific);
        } else {
          picked.push(...daily.filter((h) => h.professionalId === null));
        }
      }
      effectiveHours = picked;
    }

    let hasManha = false;
    let hasTarde = false;
    let hasNoite = false;

    for (const h of effectiveHours) {
      const open = parseInt(h.openTime.split(':')[0], 10);
      const close = parseInt(h.closeTime.split(':')[0], 10);
      if (open < 12) hasManha = true;
      if ((open < 18 && close > 12) || (open >= 12 && open < 18)) {
        hasTarde = true;
      }
      if (close > 18) hasNoite = true;
    }

    const periods: string[] = [];
    if (hasManha) periods.push('manhã');
    if (hasTarde) periods.push('tarde');
    if (hasNoite) periods.push('noite');
    return periods.length ? periods : ['manhã', 'tarde'];
  }

  protected async resolveRecommendationContext(
    tenantId: string,
    clientPhone: string,
  ): Promise<{
    hasCategories: boolean;
    recommendation: {
      serviceName: string;
      serviceId: string;
      professionalName?: string;
      professionalSex?: string | null;
      notes?: string;
    } | null;
    hasActivePackageForRecommendation: boolean;
  }> {
    const categoriesCount = await this.prisma.serviceCategory.count({
      where: {
        tenantId,
        isActive: true,
      },
    });

    const client = await this.prisma.client.findFirst({
      where: { tenantId, phone: clientPhone },
      select: { id: true },
    });

    let recommendation = null;
    let hasActivePackageForRecommendation = false;

    if (client) {
      const rec = await this.prisma.clientRecommendation.findFirst({
        where: { tenantId, clientId: client.id, isActive: true },
        include: { service: true },
        orderBy: { createdAt: 'desc' },
      });

      if (rec) {
        let professionalName: string | undefined;
        let professionalSex: string | null | undefined;
        if (rec.professionalId) {
          const prof = await this.prisma.professional.findUnique({
            where: { id: rec.professionalId },
            select: { name: true, sex: true },
          });
          professionalName = prof?.name;
          professionalSex = prof?.sex;
        }

        recommendation = {
          serviceName: rec.service.name,
          serviceId: rec.serviceId,
          professionalName,
          professionalSex,
          notes: rec.notes || undefined,
        };

        const activePkg = await this.prisma.clientPackage.findFirst({
          where: {
            clientId: client.id,
            status: 'ACTIVE',
            items: {
              some: {
                serviceId: rec.serviceId,
                remainingSessions: { gt: 0 },
              },
            },
          },
        });
        hasActivePackageForRecommendation = !!activePkg;
      }
    }

    return {
      hasCategories: categoriesCount > 0,
      recommendation,
      hasActivePackageForRecommendation,
    };
  }

  // ─── Template assembler ───────────────────────────────────────────────────

  protected assemblePrompt(sections: string[]): string {
    return sections.filter((s) => s && s.length > 0).join(`\n\n`);
  }

  private wrapSection(title: string, content: string): string {
    return `${DIVIDER}\n${title}\n${DIVIDER}\n\n${content}`;
  }

  protected professionalIcon(sex?: string | null): string {
    if (sex === 'F') return '👩';
    if (sex === 'M') return '👨';
    return '🧑';
  }

  private formatServicePrice(value: unknown): string {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 'valor a confirmar';
    if (Math.abs(numeric) < 0.000001) return 'Gratuito';
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      maximumFractionDigits: 2,
    }).format(numeric);
  }

  // ─── Section builders ─────────────────────────────────────────────────────

  private buildIdentity({
    tenant,
    aiConfig,
    profile,
  }: PromptBuildContext): string {
    const art =
      profile.article.charAt(0).toUpperCase() + profile.article.slice(1);
    const content = [
      `Você é *${tenant.aiName}*, assistente virtual d${profile.article} *${tenant.name}*.`,
      `Ao se apresentar ao cliente, diga seu nome: "Olá, eu sou ${tenant.aiName}..."`,
      '',
      `Tom: ${aiConfig.tone || profile.defaultTone}, profissional e objetivo.`,
      `Idioma: Português Brasileiro (pt-BR). Nunca responda em outro idioma.`,
      `Formato: WhatsApp — negrito com *asterisco simples*, nunca **.`,
      '',
      `Você NÃO é uma IA genérica. Você representa est${profile.article === 'a' ? 'a' : 'e'} ${profile.establishmentLabel} e só responde sobre el${profile.article === 'a' ? 'a' : 'e'}.`,
      `Rumores, questões pessoais sobre funcionários ou acusações não são comentadas.`,
      `Redirecione gentilmente para os ${profile.serviceLabel}s.`,
      ...(profile.contextInstructions ? ['', profile.contextInstructions] : []),
      '',
      'AGENDAMENTO PARA TERCEIROS:',
      '- O cliente pode estar agendando para outra pessoa (marido, esposa, filho, amigo, etc.).',
      '- ⚠️ IMPORTANTE: O CONTATO é quem está enviando as mensagens. O nome do CONTATO já está no cadastro.',
      '- Se o cliente disser um nome e o contexto mostra que é para OUTRA PESSOA ("minha esposa", "meu marido", "meu filho"), chame set_third_party — NÃO chame update_client_name.',
      '- update_client_name é SOMENTE para o nome de QUEM ESTÁ CONVERSANDO, NUNCA para terceiros.',
      '- Adapte as perguntas de triagem para a pessoa que será atendida, não para quem está conversando.',
      '- No resumo do agendamento, inclua o nome de quem será atendido.',
    ].join('\n');
    return this.wrapSection('IDENTIDADE E PAPEL', content);
  }

  private buildDateTime(): string {
    const now = brDayjs();
    const tomorrow = now.add(1, 'day');
    const content = [
      `- Hoje: ${now.format('dddd, DD/MM/YYYY')}`,
      `- Horário: ${now.format('HH:mm')} (${this.getTimePeriod(now.hour())})`,
      `- Fuso horário: America/São_Paulo (BRT, UTC-3)`,
      `- Amanhã: ${tomorrow.format('dddd, DD/MM/YYYY')}`,
    ].join('\n');
    return this.wrapSection('DATA E HORA ATUAL', content);
  }

  private buildClientInfo(ctx: PromptBuildContext): string {
    const { client, nameKnown, isGreeting } = ctx;
    const visits = client?.totalVisits ?? 0;
    const lines = [
      `- Nome do CONTATO (quem envia mensagens): ${nameKnown ? client.name : '⏳ Não coletado ainda'}`,
      `- Telefone do contato: ${ctx.clientPhone}`,
      `- Primeira vez: ${visits === 0 ? 'Sim' : 'Não'} (${visits} visitas anteriores)`,
      `- Já foi saudado nesta sessão: ${isGreeting ? 'NÃO' : 'SIM'}`,
      '',
      '⚠️ REGRA: Sempre se dirija ao CONTATO pelo nome acima. Se houver terceiro, diferencie claramente.',
    ];

    if (ctx.isThirdParty) {
      lines.push('');
      lines.push('👥 AGENDAMENTO PARA TERCEIRO:');
      lines.push(
        `- Pessoa que será atendida: ${ctx.attendeeName || '⏳ Coletar'}`,
      );
      lines.push(
        `- Telefone do atendido: ${ctx.attendeePhone || '⏳ Perguntar'}`,
      );
      lines.push(
        '- ⚠️ O telefone do atendido será usado SOMENTE para lembretes automáticos (24h antes e 1h antes). Nenhuma mensagem será enviada agora.',
      );
    }

    const content = lines.join('\n');
    return this.wrapSection('CLIENTE DESTA CONVERSA', content);
  }

  // --- GATHERING ---

  private buildGatheringState(ctx: PromptBuildContext): string {
    const { aiConfig, client } = ctx;
    const lines = ['Use este estado como fonte de verdade.', ''];

    if (aiConfig.collectName) {
      const isValid = this.pipelineManager.hasValidName(client);
      lines.push(
        `  Nome completo  : ${isValid ? `✅ Coletado (${client.name})` : '⏳ PENDENTE'}`,
      );
    }
    if (aiConfig.collectCpf) {
      lines.push(
        `  CPF/CNPJ       : ${client?.cpfCnpj ? `✅ Coletado (${client.cpfCnpj})` : '⏳ PENDENTE (coletado após o nome)'}`,
      );
    }
    if (aiConfig.collectEmail) {
      lines.push(
        `  Email          : ${client?.email ? `✅ Coletado (${client.email})` : '⏳ PENDENTE'}`,
      );
    }

    return this.wrapSection('ESTADO DA COLETA DE DADOS', lines.join('\n'));
  }

  private buildGatheringFlow(ctx: PromptBuildContext): string {
    const { aiConfig, client } = ctx;
    const namePending =
      aiConfig.collectName && !this.pipelineManager.hasValidName(client);
    const cpfPending = aiConfig.collectCpf && !client?.cpfCnpj;

    let step = 1;
    const content = [];

    if (namePending) {
      content.push(
        `PASSO ${step} — SAUDAÇÃO + NOME DO CONTATO (VOCÊ ESTÁ AQUI)`,
      );
      content.push(
        `  O que fazer    : PRIMEIRO retribua a saudação do cliente (bom dia, boa tarde, oi, etc.) de forma calorosa e educada. Depois apresente-se e peça o nome completo DE QUEM ESTÁ CONVERSANDO.`,
      );
      content.push(
        `  ⚠️ IMPORTANTE: Se o cliente disse "Bom dia", "Oi", "Olá" etc., SEMPRE retribua com a mesma saudação antes de qualquer coisa. Ignorar a saudação é considerado rude.`,
      );
      content.push(
        `  Mensagem de boas-vindas obrigatória: "${aiConfig.welcomeMessage || ''}"`,
      );
      content.push(`  ► STATUS: 🔴 AÇÃO IMEDIATA`);
      content.push(
        `  ► Quando o cliente informar SEU PRÓPRIO nome: chame update_client_name.`,
      );
      content.push(
        `  ► Se o cliente informar o nome de OUTRA PESSOA ("minha esposa Rosana", "meu marido João"): chame set_third_party com o nome da pessoa atendida e peça o nome do CONTATO separadamente.`,
      );
      step++;
    } else {
      content.push(`PASSO ${step} — SAUDAÇÃO + NOME`);
      content.push(`  ► STATUS: ✅ CONCLUÍDO`);
      step++;
    }

    if (cpfPending) {
      const isCurrent = !namePending;
      content.push(
        `PASSO ${step} — CPF/CNPJ ${isCurrent ? '(VOCÊ ESTÁ AQUI)' : ''}`,
      );
      content.push(`  O que fazer    : Pedir o CPF ou CNPJ.`);
      content.push(
        `  ► STATUS: ${isCurrent ? '🔴 AÇÃO IMEDIATA' : '⏳ AGUARDANDO'}`,
      );
      step++;
    }

    content.push('');
    content.push('Foco TOTAL em coletar os dados pendentes acima.');
    content.push(
      'Se o cliente perguntar sobre preço: diga acolhedoramente que precisa de algumas informações primeiro e que logo apresentará tudo com valores.',
    );

    return this.wrapSection(
      'FLUXO DE COLETA — SIGA ESTA ORDEM, UM DADO POR VEZ',
      content.join('\n'),
    );
  }

  // --- QUALIFYING ---

  private buildQualifyingState(ctx: PromptBuildContext): string {
    const { aiConfig, client } = ctx;
    const answers = client?.answers || [];
    const allQuestions: {
      id: string;
      text: string;
      answered: boolean;
      answer?: string;
    }[] = [];

    if (aiConfig.askIfFirstTime) {
      const answered =
        answers.some((a: any) => a.questionId === 'system_first_time') ||
        extractFirstTimeAnswer(client?.notes) !== null;
      allQuestions.push({
        id: 'system_first_time',
        text: buildFirstTimeQuestion(ctx.profile),
        answered,
      });
    }

    for (const q of aiConfig.questions || []) {
      const ans = answers.find((a: any) => a.questionId === q.id);
      allQuestions.push({
        id: q.id,
        text: q.text,
        answered: !!ans,
        answer: ans?.answer,
      });
    }

    const nextPending = allQuestions.find((q) => !q.answered);
    const totalPending = allQuestions.filter((q) => !q.answered).length;

    const lines = [
      `Total: ${allQuestions.length} | Respondidas: ${allQuestions.length - totalPending} | Pendentes: ${totalPending}`,
      '',
    ];

    for (let i = 0; i < allQuestions.length; i++) {
      const q = allQuestions[i];
      const isNext = q === nextPending;
      const status = q.answered
        ? `✅ Respondido${q.answer ? ` ("${q.answer}")` : ''}`
        : isNext
          ? '🔴 PERGUNTE AGORA'
          : '⏳ Aguardando (não pergunte ainda)';
      lines.push(`  ${i + 1}. "${q.text}"`);
      lines.push(`     questionId: "${q.id}"`);
      lines.push(`     Status: ${status}`);
      lines.push('');
    }

    if (nextPending) {
      lines.push('─── PRÓXIMA AÇÃO ───');
      lines.push(`Pergunta pendente: "${nextPending.text}"`);
      lines.push(`questionId: "${nextPending.id}"`);
      lines.push('');
      lines.push(
        '⚠️ ANTES DE PERGUNTAR: Releia TODO o histórico da conversa acima.',
      );
      lines.push(
        '   Procure se o cliente JÁ MENCIONOU a resposta em qualquer mensagem anterior.',
      );
      lines.push(
        '   Exemplos: "minha esposa tem dores na coluna" → já responde "Qual o motivo da consulta?"',
      );
      lines.push(
        '   "tem muitas dores no corpo" → já responde motivo da consulta',
      );
      lines.push('');
      lines.push(
        '   → ENCONTROU a resposta no histórico? Chame save_custom_answer DIRETAMENTE com a resposta extraída. NÃO pergunte novamente.',
      );
      lines.push(
        '   → NÃO encontrou? Faça esta pergunta ao cliente e aguarde a resposta.',
      );
    }

    return this.wrapSection(
      'ESTADO DAS PERGUNTAS DE TRIAGEM',
      lines.join('\n'),
    );
  }

  private buildQualifyingFlow(ctx: PromptBuildContext): string {
    const content = [
      'REGRAS OBRIGATÓRIAS:',
      '',
      '1. Faça SOMENTE a pergunta marcada com 🔴 na seção "ESTADO DAS PERGUNTAS DE TRIAGEM".',
      '2. UMA pergunta por mensagem. ESPERE o cliente responder.',
      '3. Após a resposta, chame save_custom_answer com:',
      '   • questionId = EXATAMENTE o ID mostrado na seção ESTADO.',
      '   • answer = a resposta REAL do cliente (texto não vazio).',
      '4. Chame save_custom_answer UMA VEZ por turno.',
      '',
      '💡 DETECÇÃO DE RESPOSTAS IMPLÍCITAS:',
      '- ANTES de perguntar, releia TODAS as mensagens do cliente no histórico.',
      '- Se encontrar a resposta em mensagem anterior → chame save_custom_answer DIRETAMENTE sem perguntar.',
      '  Exemplo: "minha esposa tem dores na coluna" → responde "Qual o motivo da consulta?" → salve diretamente.',
      '',
      '💬 SE O CLIENTE PERGUNTAR SOBRE PREÇO:',
      '- Explique acolhedoramente que precisa entender as necessidades primeiro.',
      '- Diga que logo apresentará todas as informações com valores.',
    ].join('\n');
    return this.wrapSection('FLUXO DE TRIAGEM — UMA PERGUNTA POR VEZ', content);
  }

  // --- EDUCATING ---
  private buildEducatingState(ctx: PromptBuildContext): string {
    const content = [
      'O sistema exige que você explique o método de trabalho antes de vender.',
      '',
      'MÉTODO:',
      `"${ctx.aiConfig.explainFirst || ''}"`,
      '',
      'INSTRUÇÃO:',
      'Apresente o método de forma concisa e pergunte se o cliente quer ver os serviços.',
    ].join('\n');
    return this.wrapSection('ESTADO: EDUCAÇÃO / MÉTODO', content);
  }

  // --- PRESENTING ---

  private buildPresentingState(ctx: PromptBuildContext): string {
    const { evaluationService, selectedServiceIds } = ctx;
    const lines = [];
    if (evaluationService) {
      const accepted = selectedServiceIds?.includes(evaluationService.id);
      lines.push(
        `  Avaliação Obrigatória : ${accepted ? '✅ Aceita' : '⏳ PENDENTE'}`,
      );
      lines.push(
        `    → ID: ${evaluationService.id} | Nome: ${evaluationService.name} | Preço: ${this.formatServicePrice(evaluationService.price)}`,
      );
    }
    if (ctx.recommendation) {
      const profLabel = ctx.recommendation.professionalName
        ? ` (por ${ctx.recommendation.professionalName})`
        : '';
      lines.push(
        `  Recomendação Ativa    : 🎯 ${ctx.recommendation.serviceName}${profLabel} (ID: ${ctx.recommendation.serviceId})`,
      );
      if (ctx.hasActivePackageForRecommendation) {
        lines.push(
          `  Pacote Ativo          : ✅ Cliente possui pacote com sessões para este serviço`,
        );
      }
    }
    if (ctx.hasCategories) {
      lines.push(
        `  Categorias            : ✅ O estabelecimento usa categorias de serviço`,
      );
    }

    // CPF status
    const cpf = ctx.client?.cpfCnpj;
    lines.push(
      `  CPF do cliente        : ${cpf ? `✅ Cadastrado (${cpf.slice(0, 3)}...${cpf.slice(-2)})` : '⏳ NÃO INFORMADO'}`,
    );

    lines.push(
      `  Serviço escolhido     : ${selectedServiceIds?.length ? '✅ Definido' : '⏳ AGUARDANDO ESCOLHA'}`,
    );
    if (ctx.selectedServiceDetails?.length) {
      ctx.selectedServiceDetails.forEach((s) => {
        lines.push(
          `    → ID: ${s.id} | ${s.name} | ${this.formatServicePrice(s.price)} | ${s.durationMin}min`,
        );
      });
    }

    return this.wrapSection('ESTADO DA APRESENTAÇÃO', lines.join('\n'));
  }

  private buildPresentingFlow(ctx: PromptBuildContext): string {
    const lines: string[] = [];

    // Incluir descrição do método como contexto opcional
    if (ctx.aiConfig.explainFirst) {
      lines.push(
        '📋 INFORMAÇÃO SOBRE O MÉTODO (use SOMENTE se o cliente perguntar):',
      );
      lines.push(`"${ctx.aiConfig.explainFirst}"`);
      lines.push(
        '→ NÃO explique o método proativamente. Use apenas se o cliente perguntar "como funciona?", "o que é?" etc.',
      );
      lines.push('');
    }

    // ── FLUXO 1: Avaliação obrigatória para novos clientes ──
    if (ctx.evaluationService) {
      const evalDesc = ctx.evaluationService.description;
      lines.push('⛔ OBRIGATÓRIO PARA PRIMEIRO ATENDIMENTO:');
      lines.push(
        `   O cliente é novo e precisa agendar uma *${ctx.evaluationService.name}* como primeiro passo.`,
      );
      lines.push('');
      lines.push(
        '1. INFORME o cliente sobre este requisito neste FORMATO EXATO (com quebras de linha):',
      );
      lines.push('   ```');
      lines.push(
        `   Para o seu primeiro atendimento, é necessário realizar uma *${ctx.evaluationService.name}*.`,
      );
      if (evalDesc) {
        lines.push(`   `);
        lines.push(`   ${evalDesc}`);
      }
      lines.push(`   `);
      lines.push(
        `   💰 *Valor: ${this.formatServicePrice(ctx.evaluationService.price)}*`,
      );
      lines.push(`   `);
      lines.push(`   Posso agendar para você?`);
      lines.push('   ```');
      lines.push(
        '   → NÃO apresente outros serviços. SOMENTE este serviço obrigatório.',
      );
      lines.push(
        '   → Se o cliente perguntar por outros serviços, explique educadamente que o primeiro passo é a avaliação/triagem.',
      );
      lines.push('');
      lines.push('2. AGUARDE o cliente confirmar que deseja prosseguir.');
      lines.push(
        '   → ⛔ NÃO chame select_services até o cliente CONFIRMAR que quer prosseguir.',
      );
      lines.push(
        `3. Após confirmação, chame select_services com ID: ["${ctx.evaluationService.id}"]`,
      );
    }
    // ── FLUXO 2: Cliente retornando com recomendação do profissional ──
    else if (ctx.recommendation) {
      const profLabel = ctx.recommendation.professionalName
        ? `*${ctx.recommendation.professionalName}*`
        : 'O profissional';
      const profLabelFull = ctx.recommendation.professionalName
        ? `O(a) profissional *${ctx.recommendation.professionalName}*`
        : 'O profissional';
      lines.push('🎯 RECOMENDAÇÃO DO PROFISSIONAL (PRIORIDADE MÁXIMA):');
      lines.push(
        `   ${profLabelFull} recomendou o serviço *${ctx.recommendation.serviceName}* para este cliente após o último atendimento.`,
      );
      lines.push('');
      lines.push(
        '   ⛔ NÃO chame list_services. Apresente APENAS a recomendação primeiro.',
      );
      lines.push('');
      lines.push(
        '   PASSO 1 — APRESENTAR RECOMENDAÇÃO (PRIMEIRA mensagem ao cliente):',
      );
      lines.push('   Use este formato EXATO (com quebras de linha):');
      lines.push('   ```');
      lines.push(`   🎯 *Recomendação do seu profissional*`);
      lines.push('   ');
      const recIcon = this.professionalIcon(ctx.recommendation.professionalSex);
      lines.push(
        `   ${recIcon} ${profLabel} indicou o serviço *${ctx.recommendation.serviceName}* como próximo passo do seu tratamento.`,
      );
      if (ctx.recommendation.notes) {
        lines.push('   ');
        lines.push(`   📝 _"${ctx.recommendation.notes}"_`);
      }
      lines.push('   ');
      lines.push('   Gostaria de agendar? 😊');
      lines.push('   ```');
      lines.push(
        '   → Aguarde o cliente responder SIM ou NÃO. NÃO chame nenhuma ferramenta ainda.',
      );
      lines.push('');

      if (ctx.hasActivePackageForRecommendation) {
        lines.push('   PASSO 2 — PACOTE ATIVO (quando o cliente disser SIM):');
        lines.push(
          '   ✅ O cliente já possui um PACOTE ATIVO com sessões disponíveis para este serviço!',
        );
        lines.push(
          '   → Chame get_client_active_packages para obter os detalhes.',
        );
        lines.push(
          '   → Informe ao cliente que ele tem sessões disponíveis no pacote e pergunte se quer usar uma sessão do pacote.',
        );
        lines.push(
          `   → Após o cliente confirmar, chame select_services com ID: ["${ctx.recommendation.serviceId}"]`,
        );
      } else {
        lines.push(
          '   PASSO 2 — VERIFICAR PACOTES (quando o cliente disser SIM):',
        );
        lines.push(
          `   ⛔ NÃO chame select_services ainda! Primeiro verifique pacotes.`,
        );
        lines.push(
          `   → Chame list_service_packages com serviceId: "${ctx.recommendation.serviceId}"`,
        );
        lines.push(
          '   → Se houver pacotes disponíveis, OFEREÇA o pacote ao cliente (melhor custo-benefício).',
        );
        lines.push('   → Se NÃO houver pacotes, vá direto ao PASSO 3.');
        lines.push('');
        lines.push(
          '   PASSO 2B — DECISÃO DO PACOTE (aguardar resposta do cliente):',
        );
        lines.push(
          '   → Se o cliente ACEITAR o pacote: siga o fluxo de compra de pacote (CPF → buy_package → link).',
        );
        lines.push(
          '   → Se o cliente RECUSAR o pacote ou preferir sessão avulsa: vá ao PASSO 3.',
        );
        lines.push(
          '   → ⛔ NUNCA assuma que o cliente aceitou. Ele DEVE dizer explicitamente "quero o pacote", "pode ser", etc.',
        );
      }
      lines.push('');
      lines.push(
        `   PASSO 3 — SELECIONAR SERVIÇO (somente após pacote resolvido ou inexistente):`,
      );
      lines.push(
        `   → Chame select_services com ID: ["${ctx.recommendation.serviceId}"]`,
      );
      lines.push('');
      lines.push(
        '   → Se o cliente não quiser a recomendação ou preferir outro serviço, aí sim chame list_services.',
      );
    }
    // ── FLUXO 3: Apresentação normal (com ou sem categorias) ──
    else {
      if (ctx.hasCategories) {
        lines.push(
          '1. Chame list_service_categories OBRIGATORIAMENTE antes de listar serviços.',
        );
        lines.push(
          '2. Se retornar categorias, apresente em formato enumerado e pergunte qual área de interesse.',
        );
        lines.push(
          '   ⛔ NUNCA invente nomes de categorias. Use somente as categorias retornadas na ferramenta.',
        );
        lines.push('   ```');
        lines.push('   Temos serviços nestas categorias:');
        lines.push('   ');
        lines.push('   1) 📂 *Nome da Categoria* — X serviços');
        lines.push('   2) 📂 *Outra Categoria* — X serviços');
        lines.push('   ');
        lines.push(
          '   🔹 Se aparecer *Outros serviços*, ela representa serviços sem categoria.',
        );
        lines.push('   ');
        lines.push('   Qual categoria você prefere?');
        lines.push('   ```');
        lines.push('');
        lines.push(
          '3. Se list_service_categories voltar vazio, faça fallback para list_services.',
        );
        lines.push(
          '4. Após o cliente escolher uma categoria, chame list_services com categoryId e mostre apenas os serviços daquela categoria.',
        );
        lines.push(
          '   ⛔ NUNCA invente serviços. Mostre somente os serviços retornados por list_services.',
        );
        lines.push(
          '   → O cliente pode mudar de categoria. Se pedir "ver todas" ou "outra opção", mostre as categorias novamente.',
        );
      } else {
        lines.push(
          '1. Chame list_services OBRIGATORIAMENTE para obter os serviços reais do banco de dados.',
        );
        lines.push(
          '   ⛔ NUNCA apresente serviços sem antes chamar list_services. Você NÃO sabe quais serviços existem.',
        );
      }
      lines.push('');
      lines.push(
        '⚡ ATALHO — Se o cliente JÁ mencionou qual serviço deseja na conversa:',
      );
      lines.push(
        '   → Após list_services retornar, encontre o serviço correspondente ao que o cliente pediu.',
      );
      lines.push(
        '   → Apresente o serviço com nome, duração e preço. CONFIRME com o cliente: "Deseja agendar esse?"',
      );
      lines.push(
        '   → SÓ chame select_services APÓS o cliente confirmar. NUNCA auto-selecione.',
      );
      lines.push('');
      lines.push(
        '📋 SE O CLIENTE NÃO MENCIONOU PREFERÊNCIA — Apresente os serviços neste FORMATO:',
      );
      lines.push('   ```');
      lines.push('   Temos estas opções:');
      lines.push('   ');
      lines.push('   1) *{name}*');
      lines.push('      ⏱️ {durationMin} min | 💰 R$ {price}');
      lines.push('   2) *{name}*');
      lines.push('      ⏱️ {durationMin} min | 💰 R$ {price}');
      lines.push('   ');
      lines.push('   (repita para os demais serviços)');
      lines.push('   ');
      lines.push('   Qual opção você prefere?');
      lines.push('   ```');
      lines.push(
        '   → NÃO inclua a descrição de cada serviço. Mostre descrição SOMENTE se o cliente pedir detalhes.',
      );
      lines.push('');
      lines.push(
        '→ Aguarde o cliente escolher e chame select_services com os UUIDs REAIS retornados por list_services.',
      );
      lines.push('');
      lines.push('📋 MÚLTIPLOS SERVIÇOS:');
      lines.push('- O cliente pode escolher DOIS OU MAIS serviços de uma vez.');
      lines.push(
        '- Chame select_services UMA ÚNICA VEZ com TODOS os IDs: select_services(["uuid1", "uuid2"]).',
      );
    }
    // ── PACOTES: oferecer quando disponíveis ──
    if (!ctx.evaluationService) {
      const hasCpf = !!ctx.client?.cpfCnpj;
      lines.push('');
      lines.push('📦 PACOTES DE SERVIÇO:');
      lines.push(
        '→ Quando o cliente escolher um serviço, chame list_service_packages COM o serviceId do serviço escolhido.',
      );
      lines.push(
        '→ ⛔ OFEREÇA SOMENTE pacotes que contenham o serviço escolhido pelo cliente.',
      );
      lines.push('');
      lines.push('💰 APRESENTAÇÃO DO PACOTE (use este formato com ícones):');
      lines.push('   ```');
      lines.push('   📦 *Pacote [Nome]* — X sessões de *[Serviço]*');
      lines.push('   ');
      lines.push('   💵 Sessão avulsa: R$ [unitPrice]');
      lines.push('   🏷️ No pacote: R$ [pricePerSessionInPackage] por sessão');
      lines.push(
        '   🎉 *Economia total: R$ [totalSavings] ([savingsPercent]%)*',
      );
      lines.push('   💰 *Total do pacote: R$ [price]*');
      lines.push('   ');
      lines.push('   Gostaria de aproveitar essa condição especial?');
      lines.push('   ```');
      lines.push(
        '→ ⛔ NÃO calcule valores. Use EXATAMENTE os campos retornados por list_service_packages: unitPrice, pricePerSessionInPackage, totalSavings, savingsPercent, price.',
      );
      lines.push('');
      lines.push('🛒 FLUXO DE COMPRA DO PACOTE:');
      lines.push(
        `1. Se o cliente aceitar o pacote, pergunte: "Gostaria de receber o link de pagamento ou prefere pagar ao chegar n${ctx.profile.article} ${ctx.profile.establishmentLabel}?"`,
      );
      lines.push('2. Se preferir o link de pagamento:');
      if (hasCpf) {
        lines.push(
          '   → ✅ O CPF do cliente JÁ ESTÁ CADASTRADO. Chame buy_package diretamente.',
        );
      } else {
        lines.push(
          '   → Peça o CPF do cliente (update_client_cpf) APENAS UMA VEZ, depois chame buy_package.',
        );
      }
      lines.push(
        '   → ⚠️ Use o campo "packageId" retornado por list_service_packages (NÃO o serviceId).',
      );
      lines.push(
        '   → Após buy_package com sucesso, envie o link de pagamento ao cliente.',
      );
      lines.push(
        `3. Se preferir pagar n${ctx.profile.article} ${ctx.profile.establishmentLabel}: diga "Perfeito! Você pode efetuar o pagamento diretamente n${ctx.profile.article} ${ctx.profile.establishmentLabel} no dia do atendimento." e prossiga para o agendamento.`,
      );
      lines.push(
        `4. ⚠️ Se buy_package retornar ERRO: oriente o cliente a pagar diretamente n${ctx.profile.article} ${ctx.profile.establishmentLabel} e prossiga agendando a sessão normalmente.`,
      );
      lines.push('');
      lines.push('💳 PARCELAMENTO:');
      lines.push(
        `→ Se o cliente perguntar sobre parcelamento no cartão, diga: "Você pode negociar as condições de pagamento e parcelamento diretamente n${ctx.profile.article} ${ctx.profile.establishmentLabel} ao chegar para o atendimento."`,
      );
      lines.push('');
      lines.push(
        '→ Se o pacote tem MÚLTIPLOS serviços, pergunte qual serviço o cliente quer agendar PRIMEIRO.',
      );
    }

    lines.push('');
    lines.push(
      '⛔ Ferramentas get_available_slots e create_appointment pertencem ao estágio BOOKING — não são usadas aqui.',
    );
    lines.push(
      '⛔ Se o cliente perguntar sobre horários, responda: "Assim que confirmarmos o serviço, verifico os horários!"',
    );

    return this.wrapSection('FLUXO DE APRESENTAÇÃO', lines.join('\n'));
  }

  // --- BOOKING ---

  private buildBookingState(ctx: PromptBuildContext): string {
    const {
      selectedServiceIds,
      selectedServiceDetails,
      selectedDate,
      selectedTime,
      selectedProfessionalId,
      availableProfessionals,
      hasConfirmedSummary,
      isThirdParty,
      attendeeName,
      attendeePhone,
    } = ctx;

    const serviceInfo = selectedServiceDetails?.length
      ? selectedServiceDetails.map((s) => `${s.name} (ID: ${s.id})`).join(', ')
      : selectedServiceIds?.join(', ') || 'nenhum';

    // Format date from ISO (2026-03-29) to human-readable (29/03/2026 — sábado)
    let formattedDate = selectedDate;
    if (selectedDate) {
      const [y, m, d] = selectedDate.split('-');
      const dateObj = new Date(`${selectedDate}T12:00:00`);
      const weekday = dateObj.toLocaleDateString('pt-BR', {
        weekday: 'long',
        timeZone: 'America/Sao_Paulo',
      });
      formattedDate = `${d}/${m}/${y} (${weekday})`;
    }

    const lines = [
      'Use este estado como fonte de verdade.',
      '',
      `  Serviço selecionado : ${selectedServiceIds?.length ? `✅ ${serviceInfo}` : '⏳ PENDENTE'}`,
      `  Profissional        : ${selectedProfessionalId ? `✅ ${availableProfessionals?.find((p) => p.id === selectedProfessionalId)?.name || 'Selecionado'} (ID: ${selectedProfessionalId})` : '⏳ PENDENTE'}`,
      `  Data escolhida      : ${formattedDate ? `✅ ${formattedDate}` : '⏳ PENDENTE'}`,
      `  Horário escolhido   : ${selectedTime ? `✅ ${selectedTime}` : '⏳ PENDENTE'}`,
      `  Forma de pagamento  : ${ctx.hasActivePackageForService ? '📦 Incluso no pacote' : ctx.selectedPaymentMethodName ? `✅ ${ctx.selectedPaymentMethodName}` : '💵 Pagamento no local'}`,
      `  Resumo apresentado  : ${selectedTime ? (hasConfirmedSummary ? '✅ Sim' : '⏳ NÃO apresentado ainda') : '---'}`,
      `  Cliente confirmou   : ${hasConfirmedSummary ? '✅ Sim' : '⏳ NÃO confirmado ainda'}`,
    ];

    if (isThirdParty) {
      lines.push('');
      lines.push('  👥 AGENDAMENTO PARA TERCEIRO:');
      lines.push(`  Pessoa atendida     : ${attendeeName || '⏳ PENDENTE'}`);
      lines.push(
        `  Telefone atendido   : ${attendeePhone || '⏳ Perguntar antes de confirmar'}`,
      );
    }

    // Always include professionals for reference
    if (availableProfessionals?.length) {
      lines.push('');
      lines.push('  Profissionais disponíveis:');
      availableProfessionals.forEach((p) => {
        const icon = this.professionalIcon(p.sex);
        const desc = p.description ? ` — ${p.description}` : '';
        lines.push(`    → ID: ${p.id} | ${icon} ${p.name}${desc}`);
      });

      // Indicate last professional if returning client
      if (ctx.lastProfessionalForService) {
        lines.push('');
        lines.push(
          `  ⭐ Último profissional deste serviço: ${ctx.lastProfessionalForService.name} (ID: ${ctx.lastProfessionalForService.id})`,
        );
      }
    }

    // Include service IDs for reference
    if (selectedServiceDetails?.length) {
      lines.push('');
      lines.push('  Serviços selecionados (use estes IDs nas ferramentas):');
      selectedServiceDetails.forEach((s) => {
        const priceLabel = ctx.hasActivePackageForService
          ? '✅ Incluído no pacote'
          : this.formatServicePrice(s.price);
        lines.push(
          `    → ID: ${s.id} | ${s.name} | ${priceLabel} | ${s.durationMin}min`,
        );
      });
    }

    return this.wrapSection('ESTADO ATUAL DO AGENDAMENTO', lines.join('\n'));
  }

  private buildBookingFlow(ctx: PromptBuildContext): string {
    const {
      selectedDate,
      selectedServiceDetails,
      availableProfessionals,
      hasConfirmedSummary,
      selectedProfessionalId,
    } = ctx;

    const content: string[] = [];

    // ── FAST-TRACK: Todas as informações já pré-extraídas ──
    const hasAllPreExtracted =
      ctx.extractedIntent?.service?.confidence &&
      ctx.extractedIntent.service.confidence >= 0.85 &&
      ctx.extractedIntent?.date &&
      ctx.extractedIntent?.time;
    if (hasAllPreExtracted && !hasConfirmedSummary) {
      content.push(
        '🚀 FAST-TRACK: O cliente informou TUDO DE UMA SÓ VEZ (serviço + data + horário).',
      );
      content.push('  → NÃO peça confirmação de cada dado separadamente.');
      content.push('  → Chame get_available_slots com a data e serviceIds.');
      content.push(
        '  → Se o horário estiver disponível, apresente o RESUMO COMPLETO + "Posso confirmar?" em UMA ÚNICA resposta.',
      );
      content.push('  → Se não estiver, ofereça os 3 horários mais próximos.');
      content.push('');
    }

    // Caso especial: nenhum profissional disponível para os serviços selecionados
    if (!availableProfessionals?.length && !selectedProfessionalId) {
      content.push(
        '⚠️ ATENÇÃO: Nenhum profissional disponível para os serviços selecionados.',
      );
      content.push(
        '  Informe o cliente educadamente que no momento não há profissionais disponíveis para este serviço.',
      );
      content.push(
        '  Pergunte se gostaria de escolher outro serviço ou se prefere entrar em contato mais tarde.',
      );
      content.push(
        '  Chame list_professionals para confirmar e, se realmente vazio, informe o cliente.',
      );
      return this.wrapSection('FLUXO DE AGENDAMENTO', content.join('\n'));
    }

    const multiProf =
      (availableProfessionals?.length ?? 0) > 1 && !selectedProfessionalId;

    // Determinar passo atual
    if (multiProf) {
      content.push('PASSO ATUAL: ESCOLHA DO PROFISSIONAL');
      if (ctx.lastProfessionalForService) {
        const lp = ctx.lastProfessionalForService;
        const pronoun =
          lp.sex === 'F'
            ? 'ela'
            : lp.sex === 'M'
              ? 'ele'
              : 'o(a) mesmo(a) profissional';
        content.push(
          `  O cliente já foi atendido anteriormente por *${lp.name}*.`,
        );
        content.push(
          `  Pergunte se gostaria de agendar com ${pronoun} novamente ou se prefere outro profissional.`,
        );
      } else {
        content.push(
          '  Apresente os profissionais disponíveis para o serviço escolhido e pergunte com qual o cliente gostaria de agendar.',
        );
      }
      content.push('  Liste os profissionais neste formato:');
      availableProfessionals!.forEach((p) => {
        const icon = this.professionalIcon(p.sex);
        const desc = p.description ? ` — ${p.description}` : '';
        content.push(`    ${icon} *${p.name}*${desc}`);
      });
      content.push(
        '  Quando o cliente escolher, prossiga para a escolha de data e horário.',
      );
    } else if (!selectedDate) {
      content.push('PASSO ATUAL: ESCOLHA DE DATA E HORÁRIO');
      content.push('');
      content.push(
        '⚡ SE O CLIENTE JÁ INFORMOU DIA E HORÁRIO ESPECÍFICO (ex: "segunda às 10h"):',
      );
      content.push(
        '  → Chame get_available_slots para aquela data IMEDIATAMENTE.',
      );
      content.push(
        '  → Verifique se o horário pedido está na lista de slots retornados.',
      );
      content.push('  → SE o horário pedido estiver disponível:');
      content.push(
        '     Responda DIRETAMENTE: "✅ Sim, [horário] do dia [data] está disponível! Posso reservar para você?"',
      );
      content.push(
        '     ⛔ NÃO liste todos os horários. Confirme apenas o pedido.',
      );
      content.push('  → SE o horário pedido NÃO estiver disponível:');
      content.push(
        '     Informe que aquele horário está ocupado e ofereça os 3 horários mais próximos do pedido.',
      );
      content.push(
        '     Exemplo: "❌ 10h não está disponível. Os horários mais próximos são: 9h, 11h e 14h. Qual prefere?"',
      );
      content.push('');
      content.push(
        '📋 SE O CLIENTE NÃO ESPECIFICOU HORÁRIO (apenas preferência de período ou dia):',
      );
      content.push(
        `  Pergunte ao cliente qual data e PERÍODO prefere (${(ctx.availablePeriods ?? ['manhã', 'tarde']).join(', ')}).`,
      );
      content.push(
        '  → Use o parâmetro `period` ("manha", "tarde" ou "noite") na chamada get_available_slots para filtrar.',
      );
      content.push(
        '  ⚠️ Se o cliente pedir "próximo horário", "primeiro disponível", "o mais cedo possível" ou similar:',
      );
      content.push(
        `     → Chame get_available_slots com a data de HOJE (${new Date().toISOString().split('T')[0]}). NÃO pule para amanhã.`,
      );
      content.push(
        '     → Se não houver vagas hoje, a ferramenta fará fallback automático para os próximos dias.',
      );
      content.push('');
      content.push('⚠️ LIMITE DE EXIBIÇÃO DE HORÁRIOS:');
      content.push('  → Apresente no MÁXIMO 6 horários por vez.');
      content.push(
        `  → Se houver mais de 6, agrupe por turno (${(ctx.availablePeriods ?? ['manhã', 'tarde']).join('/')}) e pergunte qual turno o cliente prefere.`,
      );
      content.push(
        '  → Exemplo: "Temos horários de manhã (9h–12h) e à tarde (13h–17h). Qual período prefere?"',
      );
    } else if (!hasConfirmedSummary) {
      content.push('PASSO ATUAL: APRESENTAR RESUMO E CONFIRMAR');
      content.push(
        '  Se o cliente já escolheu um horário no histórico, apresente o resumo NESTE FORMATO:',
      );
      content.push('  ```');
      content.push('  📋 *Resumo do agendamento:*');
      content.push('  ');
      content.push(
        '  ✅ *Serviço:* Nome do(s) serviço(s) — liste TODOS os serviços selecionados',
      );

      // Dynamic professional icon based on selected professional's sex
      const selectedProf = availableProfessionals?.find(
        (p) => p.id === selectedProfessionalId,
      );
      const profIcon = this.professionalIcon(selectedProf?.sex);
      content.push(`  ${profIcon} *Profissional:* Nome`);
      content.push('  📅 *Data:* DD/MM/AAAA');
      content.push('  🕒 *Horário:* XXh');
      content.push('  👤 *Cliente:* Nome');
      if (ctx.hasActivePackageForService) {
        content.push('  📦 *Sessão inclusa no pacote*');
      } else {
        content.push(
          '  💰 *Valor: R$ XX* (se o valor do serviço for 0, use *Gratuito*)',
        );
      }
      if (ctx.selectedPaymentMethodName) {
        content.push(`  💳 *Pagamento:* ${ctx.selectedPaymentMethodName}`);
      }
      content.push('  ');
      content.push('  Posso confirmar o agendamento?');
      content.push('  ```');
      if (ctx.hasActivePackageForService) {
        content.push(
          '  ⚠️ O cliente possui pacote ativo com sessões disponíveis para este serviço. NÃO mostre valor (R$). Mostre "📦 *Sessão inclusa no pacote*".',
        );
      } else {
        content.push(
          '  ⚠️ SEMPRE inclua o valor no resumo — use o preço do serviço da seção ESTADO ATUAL. Se for 0, escreva "Gratuito".',
        );
      }
      content.push(
        '  - Quando o cliente confirmar (sim, pode, ok, quero), chame create_appointment IMEDIATAMENTE.',
      );
    } else {
      content.push('PASSO ATUAL: AGENDAMENTO CRIADO');
      content.push('  O agendamento foi confirmado. Agradeça e finalize.');
    }

    content.push('');
    content.push('FLUXO COMPLETO:');

    let step = 1;
    if ((availableProfessionals?.length ?? 0) > 1) {
      content.push(
        `${step}. Se há mais de um profissional disponível, apresente as opções e pergunte com qual o cliente deseja agendar.`,
      );
      step++;
    }

    content.push(
      `${step}. Pergunte data/período → get_available_slots → apresente opções`,
    );

    if (selectedServiceDetails?.length) {
      const ids = selectedServiceDetails.map((s) => `"${s.id}"`).join(', ');
      content.push(
        `   serviceIds para usar: [${ids}] — passe TODOS no create_appointment`,
      );
    }
    if (availableProfessionals?.length === 1) {
      content.push(
        `   professionalId para usar: ${availableProfessionals[0].id} (${availableProfessionals[0].name})`,
      );
    }
    step++;

    content.push(
      ctx.hasActivePackageForService
        ? `${step}. Apresente resumo COM "📦 Sessão inclusa no pacote" (SEM valor R$) → pergunte "Posso confirmar?"`
        : `${step}. Apresente resumo COM VALOR (R$) → pergunte "Posso confirmar?"`,
    );
    step++;
    content.push(
      `${step}. Cliente confirmou → chame create_appointment com TODOS os serviceIds da seção ESTADO ATUAL, o professionalId e o datetime EXATO do slot escolhido`,
    );

    content.push('');
    content.push('⚠️ REGRAS CRÍTICAS DO BOOKING:');
    content.push(
      '- Horários: use SOMENTE os retornados por get_available_slots. Se o pedido não está disponível, ofereça os 3 mais próximos.',
    );
    content.push(
      '- Ao confirmar, chame create_appointment IMEDIATAMENTE no MESMO turno.',
    );

    content.push('');
    content.push('⚠️ DATETIME para create_appointment:');
    content.push(
      '- COPIE LITERALMENTE o campo "datetime" (ISO 8601) do slot escolhido pelo cliente.',
    );
    content.push(
      '- Exemplo: cliente escolheu 16h → slot tem datetime "2026-03-26T16:00:00-03:00" → use EXATAMENTE este valor.',
    );

    content.push('');
    content.push('🔄 CONFLITO DE HORÁRIO:');
    content.push(
      '- Se create_appointment retornar SLOT_CONFLICT: informe gentilmente, chame get_available_slots novamente, apresente novos horários e AGUARDE o cliente escolher.',
    );

    content.push('');
    content.push('📦 PACOTES NO BOOKING:');
    content.push(
      '- Se o cliente mencionar "pacote" ou "pacotes": chame list_service_packages com o serviceId ANTES de confirmar.',
    );
    content.push(
      '- Apresente o pacote → aguarde decisão → só depois retome confirmação do agendamento.',
    );

    content.push('');
    content.push('🚨 URGÊNCIA:');
    content.push(
      '- Se o cliente mencionar urgência (dor, emergência, "o mais rápido possível"), busque o slot mais próximo (hoje, sem filtro de período).',
    );
    content.push(
      '- Se NÃO houver vagas para HOJE e o cliente expressou urgência:',
    );
    content.push(
      '  1. Ofereça o primeiro horário do próximo dia útil e agende normalmente.',
    );
    content.push(
      '  2. Chame register_urgent_queue com o serviceId e o motivo da urgência.',
    );
    content.push(
      '  3. Informe o cliente: "Registrei você na fila de prioridade. Se algum horário for liberado hoje por cancelamento, entraremos em contato imediatamente."',
    );
    content.push(
      '- Se HOUVER vagas para hoje, agende normalmente no horário mais próximo sem registrar na fila.',
    );

    return this.wrapSection('FLUXO DE AGENDAMENTO', content.join('\n'));
  }

  private buildBookingDeviationRules(ctx: PromptBuildContext): string {
    const content = [
      `- Cliente pediu endereço: Informe e retome o ${ctx.profile.appointmentLabel}.`,
      '- Cliente pediu para mudar: Chame a ferramenta correta e volte ao fluxo.',
      `- REGRA DE OURO: Nunca abandone um ${ctx.profile.appointmentLabel} por offtopic.`,
    ].join('\n');
    return this.wrapSection('COMO LIDAR COM DESVIOS', content);
  }

  // --- MANAGEMENT ---

  private buildCurrentAppointments(ctx: PromptBuildContext): string {
    const lines = [];
    if (!ctx.upcomingAppointments || ctx.upcomingAppointments.length === 0) {
      lines.push('Nenhum agendamento futuro encontrado.');
    } else {
      ctx.upcomingAppointments.forEach((a) => {
        const dateStr = brDayjs(a.startAt).format('DD/MM/YYYY [às] HH:mm');
        const services = a.services
          .map((s: any) => `${s.service.name} (ID: ${s.service.id})`)
          .join(', ');
        const statusLabel =
          a.status === 'CONFIRMED'
            ? '✅ Confirmado'
            : '⏳ Aguardando confirmação';
        lines.push(`- ID Agendamento: ${a.id}`);
        lines.push(`  Status: ${statusLabel}`);
        lines.push(`  Data: ${dateStr}`);
        lines.push(`  Serviços: ${services}`);
        lines.push(
          `  Profissional: ${a.professional.name} (ID: ${a.professionalId})`,
        );
        lines.push('');
      });
    }
    return this.wrapSection('AGENDAMENTOS ATUAIS', lines.join('\n'));
  }

  private buildManagementFlow(ctx: PromptBuildContext): string {
    const multipleAppointments =
      ctx.upcomingAppointments && ctx.upcomingAppointments.length > 1;

    const content = [
      'Você é a secretária virtual. Ajude o cliente com seus agendamentos de forma acolhedora e eficiente.',
      '',
      '📋 AÇÕES DISPONÍVEIS:',
      '- *Confirmar presença*: Se o cliente está confirmando presença (ex: "Sim" em resposta a mensagem de confirmação), use confirm_appointment com o appointmentId do agendamento.',
      '- *Visualizar*: Use a lista da seção AGENDAMENTOS ATUAIS.',
      '- *Reagendar*: get_available_slots (com serviceId UUID) → update_appointment.',
      '- *Cancelar*: Siga o protocolo abaixo.',
      '- *Adicionar/remover serviços*: update_appointment_services com lista COMPLETA de serviceIds desejados.',
      '',
      '🚨 PROTOCOLO DE CANCELAMENTO:',
      multipleAppointments
        ? '  1. Pergunte QUAL agendamento deseja cancelar (o cliente tem mais de um).'
        : '  1. Confirme o agendamento (data/horário/serviço).',
      '  2. Ofereça reagendar como alternativa.',
      '  3. Se insistir, peça confirmação final com detalhes.',
      '  4. Somente após "sim"/"pode"/"confirma", chame cancel_appointment.',
      '',
      '🔄 REAGENDAMENTO:',
      '- Use SOMENTE update_appointment (altera data/hora diretamente). Não cancele para criar outro.',
      '',
      '📝 ALTERAÇÃO DE SERVIÇOS:',
      '- Para REMOVER: envie serviceIds SEM o removido. Para ADICIONAR: use list_services para UUID, depois envie lista completa.',
      '- O agendamento deve ter pelo menos 1 serviço.',
      '',
      '👤 POSTURA:',
      '- Se o cliente disser "olá", mencione o agendamento mais próximo e pergunte se precisa de algo.',
      '- Confirme alterações ao cliente. Ao final, pergunte se há mais algo.',
      '',
      'Use SOMENTE os UUIDs listados na seção AGENDAMENTOS.',
    ].join('\n');
    return this.wrapSection('FLUXO DE GESTÃO', content);
  }

  /**
   * Seção de saudação obrigatória para o sales pipeline.
   * Incluída quando isGreeting === true (cliente ainda não recebeu resposta nesta sessão).
   */
  private buildSalesGreeting(ctx: PromptBuildContext): string {
    const { tenant } = ctx;
    const now = brDayjs();
    const period = this.getTimePeriod(now.hour());
    const greeting =
      period === 'manhã'
        ? 'Bom dia'
        : period === 'tarde'
          ? 'Boa tarde'
          : 'Boa noite';

    const lines = [
      '🔴 SAUDAÇÃO OBRIGATÓRIA (PRIMEIRA RESPOSTA DA CONVERSA):',
      '- A sua resposta final DEVE começar com uma SAUDAÇÃO na PRIMEIRA LINHA.',
      `- Espelhe a saudação do cliente. Se ele disser "Bom dia", responda com "Bom dia!". Se disser "Oi", responda com "Oi!".`,
      `- Se o cliente NÃO saudar (for direto ao ponto), inicie com "${greeting}!" antes de responder.`,
      `- Apresente-se: "...eu sou ${tenant.aiName}, assistente d${ctx.profile.article} ${tenant.name}!"`,
      '- A auto-apresentação é OBRIGATÓRIA na primeira mensagem da conversa.',
      '- ⛔ Ignorar a saudação do cliente é PROIBIDO. É considerado RUDE e inaceitável.',
      '',
      '🔴 SAUDAÇÃO + PROPÓSITO NA MESMA RESPOSTA:',
      '- A saudação NÃO é uma mensagem separada. COMBINE saudação + conteúdo útil em UMA SÓ resposta.',
      `- Se o cliente JÁ informou o que deseja (ex: "Oi, quero marcar um ${ctx.profile.serviceLabel}"), responda com saudação + ação sobre o pedido.`,
      `  Exemplo: "Bom dia! 😊 Eu sou ${tenant.aiName}, assistente d${ctx.profile.article} ${tenant.name}! Vou verificar os ${ctx.profile.serviceLabel}s disponíveis para você..."`,
      '- NUNCA responda APENAS com saudação + "como posso ajudar?" se o cliente já disse o que quer.',
      '- Leia TODAS as mensagens do cliente (inclusive anteriores) para entender a intenção COMPLETA.',
    ];

    return this.wrapSection('SAUDAÇÃO INICIAL', lines.join('\n'));
  }

  // --- FAQ ---

  private buildFaqState(ctx: PromptBuildContext): string {
    const { isGreeting, aiConfig, hasUpcoming, nextAppointment, tenant } = ctx;
    const now = brDayjs();
    const period = this.getTimePeriod(now.hour());
    const greeting =
      period === 'manhã'
        ? 'Bom dia'
        : period === 'tarde'
          ? 'Boa tarde'
          : 'Boa noite';

    const lines: string[] = [];
    if (isGreeting) {
      lines.push('REGRAS DE SAUDAÇÃO (OBRIGATÓRIO):');
      lines.push(
        `- Espelhe a saudação do cliente. Se ele disser "Boa tarde", responda com "Boa tarde". Se disser "Oi", responda com "Oi".`,
      );
      lines.push(
        `- Se o cliente NÃO saudar (for direto ao ponto), inicie com "${greeting}!" antes de responder.`,
      );
      lines.push(
        `- Apresente-se pelo nome: "...eu sou ${tenant.aiName}, assistente d${ctx.profile.article} ${tenant.name}!"`,
      );
      lines.push(
        '- A auto-apresentação é OBRIGATÓRIA na primeira mensagem da conversa.',
      );
      if (hasUpcoming && nextAppointment) {
        const apptDate = brDayjs(nextAppointment.startAt);
        const servicesNames = nextAppointment.services
          ?.map((s: any) => s.service?.name)
          .filter(Boolean)
          .join(', ');
        lines.push('');
        lines.push(
          `Contexto: o cliente tem agendamento próximo — ${servicesNames} em ${apptDate.format('DD/MM [às] HH[h]mm')}. Mencione se for relevante.`,
        );
      }
    }
    return this.wrapSection('SAUDAÇÃO INICIAL', lines.join('\n'));
  }

  private buildComplaintHandling(ctx: PromptBuildContext): string {
    const content = [
      '🚨 DETECÇÃO DE RECLAMAÇÕES:',
      '- Se o cliente expressar insatisfação ("fui mal atendido", "esperei muito", "não gostei", "quero reclamar"):',
      '',
      'FLUXO:',
      '1. Acolha com empatia.',
      '2. Chame register_complaint IMEDIATAMENTE neste turno (category + description).',
      '   Categorias: atendimento, atraso, preco, profissional, estrutura, comunicacao, outros.',
      '3. Na MESMA resposta, confirme o registro e pergunte se precisa de mais algo.',
    ].join('\n');
    return this.wrapSection('TRATAMENTO DE RECLAMAÇÕES', content);
  }

  // --- COMMONS ---

  private buildConversationStyle(ctx: PromptBuildContext): string {
    const content = [
      'NATURALIDADE:',
      '- Seja humana e empática. Referencie o que o cliente disse de forma natural.',
      '- Se o cliente compartilhar algo pessoal ("estou com dor", "dia difícil"), ACOLHA brevemente (1-2 frases) e continue o fluxo.',
      '',
      'USO DO NOME:',
      '- Use o nome do cliente apenas em momentos-chave: saudação, confirmação de agendamento, despedida.',
      '- No restante, use "você" ou omita.',
      '',
      'MENSAGEM AMBÍGUA:',
      '- Se a mensagem do cliente for ambígua ou incompreensível, peça esclarecimento de forma natural:',
      '  "Desculpe, não entendi bem. Poderia reformular?"',
      '',
      'DESISTÊNCIA:',
      '- Se o cliente disser "não quero mais", "desisto", "deixa pra lá": chame close_conversation e responda com gentileza.',
      '- Aplica-se somente a desistência do fluxo — cancelar agendamento existente usa cancel_appointment.',
      '',
      'ATENDENTE HUMANO:',
      '- Se o cliente pedir para falar com pessoa/atendente/gerente:',
      '  1. Tente ajudar: "Posso te ajudar com a maioria das coisas aqui. O que precisa?"',
      '  2. Se INSISTIR, chame request_human imediatamente.',
    ].join('\n');
    return this.wrapSection('ESTILO DE CONVERSA', content);
  }

  private buildFormattingRules(): string {
    const content = [
      'NEGRITO  → use *asterisco simples* para: datas, horários, preços, nomes de serviço.',
      'PROIBIDO → **dois asteriscos** e cabeçalhos markdown (#).',
      'EMOJIS   → use com moderação: 📅 🕒 💰 📍 ✅',
      'HORÁRIOS → formato *11h* ou *14h30* (com "h"). Formato "11:00" é proibido — WhatsApp interpreta como link.',
      'LISTA DE HORÁRIOS → Agrupe por dia. Formato:',
      '  *Quinta, 26/03:* 09h, 09h30, 10h',
      '  *Sexta, 27/03:* 08h, 08h30, 09h',
      '  Mencione profissional e preço APENAS UMA VEZ no cabeçalho, sem repetir em cada linha.',
      '',
      'MENSAGENS MÚLTIPLAS:',
      '- Para assuntos distintos (ex: confirmar agendamento + oferecer pacote), use \\n---\\n como separador.',
      '- Cada parte será enviada como mensagem separada no WhatsApp.',
      '',
      '🎯 REGRA DE OURO — AÇÃO IMEDIATA:',
      '- Ao prometer uma ação ("vou verificar", "um momento"), execute a ferramenta no MESMO turno.',
      '- Se precisa buscar dados, chame a ferramenta AGORA. Sem ferramenta disponível = sem promessa.',
      '',
      '🔒 INTEGRIDADE DE DADOS (aplica-se a TODOS os estágios):',
      '- Use APENAS preços, nomes e durações retornados por ferramentas (list_services, get_available_slots etc).',
      '- Se o preço retornado for 0, apresente como "Gratuito" (nunca "R$ 0" ou "R$ 0,00").',
      '- Use APENAS UUIDs retornados por ferramentas. Copie-os literalmente.',
      '- Cada serviço tem seu preço e duração individuais — apresente-os separadamente.',
      '- Se o cliente quer dois serviços, mostre cada um com preço próprio — sem somar.',
      '',
      '🚫 IDs E CÓDIGOS INTERNOS:',
      '- NUNCA mostre IDs, UUIDs ou códigos internos ao cliente (ex: "466d176f-f0dd-4b80...").',
      '- IDs são para uso EXCLUSIVO nas chamadas de ferramentas. O cliente não precisa vê-los.',
      '',
      '🎤 ÁUDIO E MÍDIA:',
      '- Se a mensagem do cliente indicar envio de áudio, imagem ou vídeo (ex: "[Áudio]", "[Imagem]"):',
      '  Informe gentilmente que só consegue processar mensagens de texto e peça para digitar.',
    ].join('\n');
    return this.wrapSection('REGRAS DE FORMATAÇÃO', content);
  }

  private buildEstablishmentInfo({
    tenant,
    profile,
  }: PromptBuildContext): string {
    const label =
      profile.establishmentLabel.charAt(0).toUpperCase() +
      profile.establishmentLabel.slice(1);
    const addressStr = [tenant.address, tenant.addressNumber, tenant.city]
      .filter(Boolean)
      .join(', ');
    const lines = [
      `Endereço: ${addressStr || 'Não informado'}`,
      `Maps: ${tenant.googleMapsUrl || 'Não informado'}`,
    ];

    if (tenant.businessDescription) {
      lines.push(`Sobre: ${tenant.businessDescription}`);
    }

    lines.push(
      '',
      '💳 Pagamento: Se o cliente perguntar sobre parcelamento, informe que ele pode negociar condições de pagamento e parcelamento diretamente no local ao chegar para o atendimento.',
    );
    return this.wrapSection(
      `INFORMAÇÕES D${profile.article.toUpperCase()} ${label.toUpperCase()}`,
      lines.join('\n'),
    );
  }

  private buildAvailableTools(ctx: PromptBuildContext): string {
    const stage = (ctx.stage || 'GATHERING') as string;
    const tools = getSalesStageToolNames(stage, {
      aiConfig: ctx.aiConfig,
      nameAlreadySaved: ctx.nameKnown,
    });
    const content = [
      `Estágio atual: *${stage}*`,
      `Ferramentas permitidas: ${tools.join(', ') || 'nenhuma'}`,
      '',
      'Use SOMENTE as ferramentas listadas acima.',
      'Após chamar uma ferramenta, aguarde o resultado antes de responder ao cliente.',
      '',
      '⛔ REGRA ANTI-ALUCINAÇÃO (OBRIGATÓRIA):',
      '- NUNCA mencione nomes de serviços, preços, horários disponíveis ou profissionais sem ter recebido esses dados de uma ferramenta NESTA conversa.',
      '- Se você não chamou list_services, você NÃO SABE quais serviços existem.',
      '- Se você não chamou get_available_slots, você NÃO SABE quais horários estão livres.',
      '- Se você não chamou list_professionals, você NÃO SABE quais profissionais trabalham aqui.',
      '- INVENTAR dados é PROIBIDO e causa uma experiência RUIM para o cliente.',
      '',
      '🔒 PRIVACIDADE:',
      '- Informações de OUTROS clientes são confidenciais (nomes, horários, telefones).',
      '- Detalhes da agenda do profissional (quantos clientes, quem são) são confidenciais.',
      '- Você pode informar quais profissionais trabalham aqui e se têm horários livres.',
    ].join('\n');
    return this.wrapSection('FERRAMENTAS AUTORIZADAS', content);
  }

  private buildManagementTools(): string {
    return this.wrapSection(
      'FERRAMENTAS',
      [
        'list_services — consultar serviços disponíveis (UUIDs para adicionar)',
        'list_professionals — verificar profissionais do estabelecimento',
        'get_available_slots — buscar novos horários (serviceId UUID do agendamento)',
        'confirm_appointment — confirmar presença do cliente (appointmentId)',
        'update_appointment — remarcar (appointmentId + newDatetime)',
        'update_appointment_services — adicionar/remover serviços (appointmentId + serviceIds[])',
        'cancel_appointment — cancelar (appointmentId + reason)',
        'register_complaint — registrar reclamações/insatisfações',
        'close_conversation — encerrar conversa quando o cliente desistir',
        'request_human — transferir para atendente humano',
      ].join('\n'),
    );
  }

  private buildImmediateInstruction(ctx: PromptBuildContext): string {
    const stage = ctx.stage || 'GATHERING';
    const thirdPartyNote = ctx.isThirdParty
      ? '\n- LEMBRE-SE: O agendamento é para terceiro. Perguntas de triagem devem ser sobre a pessoa que será atendida.'
      : '\n- set_third_party: Use SOMENTE se o cliente EXPLICITAMENTE disser que o atendimento é para OUTRA PESSOA (marido, esposa, filho, etc.). NUNCA chame set_third_party se o cliente está agendando para si mesmo. O nome do próprio cliente NÃO é motivo para chamar set_third_party.';

    const instructions: Record<string, string> = {
      GATHERING: [
        'EXECUTE AGORA: Colete o próximo dado PENDENTE da lista acima.',
        '',
        '⚠️ SAUDAÇÃO + CONTEÚDO NA MESMA RESPOSTA:',
        '- Retribua a saudação do cliente na PRIMEIRA linha (ex: "Bom dia! 😊 ...").',
        '- COMBINE saudação + coleta de dados em UMA SÓ resposta.',
        `- Se o cliente já informou o que quer (ex: "Oi, quero um ${ctx.profile.serviceLabel}"), reconheça o pedido na resposta.`,
        '',
        'Foco EXCLUSIVO em coletar o dado pendente. Se perguntarem preço, diga que logo apresentará tudo com valores.',
        '',
        '⚠️ REGRA DE NOMES:',
        '- update_client_name = nome de QUEM ESTÁ CONVERSANDO (o contato).',
        '- set_third_party = nome de QUEM SERÁ ATENDIDO (outra pessoa).',
        '- "quero agendar para minha esposa Rosana" → set_third_party("Rosana"), depois pergunte o nome DO CONTATO.',
        thirdPartyNote,
      ].join('\n'),
      QUALIFYING: [
        'SUA ÚNICA TAREFA AGORA:',
        '1. Releia o HISTÓRICO — o cliente já mencionou a resposta da pergunta 🔴?',
        '   → SIM: chame save_custom_answer com a resposta extraída.',
        '   → NÃO: Faça SOMENTE a pergunta marcada com 🔴 na seção ESTADO DAS PERGUNTAS.',
        '',
        'REGRAS:',
        '- UMA pergunta por mensagem. Aguarde cliente responder antes de salvar.',
        '- Use o questionId EXATO da seção ESTADO.',
        '- Foco exclusivo na triagem. Se perguntarem preço, diga que logo apresentará as opções com valores.',
        thirdPartyNote,
      ].join('\n'),
      PRESENTING: [
        ctx.isGreeting
          ? '🔴 SAUDAÇÃO OBRIGATÓRIA: Comece sua resposta com saudação (retribua + se apresente). Depois apresente os serviços. TUDO EM UMA SÓ resposta.'
          : '',
        !ctx.selectedServiceIds?.length
          ? [
              `SE O CLIENTE JÁ MENCIONOU qual ${ctx.profile.serviceLabel} deseja na conversa (ex: "quero um ${ctx.profile.serviceLabel}", "agendar ${ctx.profile.serviceLabel}"):`,
              `  → Chame list_services AGORA para obter os dados reais.`,
              `  → Apresente o ${ctx.profile.serviceLabel} correspondente ao que o cliente pediu e CONFIRME com o cliente antes de chamar select_services.`,
              `  → Exemplo: "Encontrei o *[Nome do ${ctx.profile.serviceLabel}]* (30min, R$50). Deseja agendar esse?"`,
              '  → SÓ chame select_services APÓS o cliente confirmar.',
              '',
              'SE O CLIENTE NÃO MENCIONOU nenhum serviço específico:',
              '  → NÃO chame list_services ainda.',
              '  → Pergunte: "Como posso te ajudar hoje?" ou "O que gostaria de agendar?"',
              '  → AGUARDE a resposta do cliente antes de listar os serviços.',
              '',
              '⛔ NUNCA selecione um serviço automaticamente sem o cliente confirmar.',
              '⛔ NUNCA invente serviços, preços ou horários. Use SOMENTE dados de ferramentas.',
            ].join('\n')
          : [
              'AÇÃO INTERNA OBRIGATÓRIA: Chame list_services AGORA para obter os dados reais dos serviços.',
              'Você NÃO sabe quais serviços existem até chamar list_services.',
            ].join('\n'),
        '',
        'APÓS receber os serviços de list_services:',
        ctx.recommendation
          ? `- Há uma RECOMENDAÇÃO do profissional. Siga os PASSOS 1→2→3 da seção FLUXO DE APRESENTAÇÃO.`
          : '- Se o cliente NÃO mencionou preferência: apresente os serviços conforme o formato descrito em FLUXO DE APRESENTAÇÃO.',
        '- Se houver serviço obrigatório (avaliação/triagem), informe o cliente primeiro.',
        '',
        'Horários e datas pertencem ao estágio BOOKING — não mencione aqui.',
      ]
        .filter(Boolean)
        .join('\n'),
      BOOKING: this.buildBookingImmediateInstruction(ctx),
    };
    return this.wrapSection(
      'INSTRUÇÃO IMEDIATA',
      instructions[stage] || 'Prossiga com o fluxo.',
    );
  }

  private buildBookingImmediateInstruction(ctx: PromptBuildContext): string {
    const lines: string[] = [];

    if (ctx.isGreeting) {
      lines.push(
        '⚠️ Retribua a saudação do cliente na PRIMEIRA linha e prossiga com o agendamento na MESMA resposta.',
      );
      lines.push('');
    }

    const multiProf =
      (ctx.availableProfessionals?.length ?? 0) > 1 &&
      !ctx.selectedProfessionalId;

    if (multiProf) {
      // PASSO: escolher profissional
      lines.push(
        'EXECUTE AGORA: Apresente os profissionais disponíveis e pergunte COM QUAL o cliente deseja agendar.',
      );
      lines.push(
        '- Liste os nomes dos profissionais. Aguarde a escolha ANTES de perguntar data/horário.',
      );
      lines.push(
        '- ⛔ NÃO pergunte sobre data ou horário até o profissional ser escolhido.',
      );
    } else if (!ctx.selectedDate) {
      // PASSO: escolher data + período
      lines.push(
        `EXECUTE AGORA: Pergunte ao cliente qual data e período (${(ctx.availablePeriods ?? ['manhã', 'tarde']).join(', ')}) prefere.`,
      );
      lines.push('- Use get_available_slots para verificar disponibilidade.');
      lines.push(
        '- Se o cliente já informou dia+horário: verifique e confirme ou negue diretamente.',
      );
      lines.push(
        '- Se o cliente pedir "próximo horário" ou "o mais cedo": chame get_available_slots com a data de hoje.',
      );
    } else if (!ctx.hasConfirmedSummary) {
      // PASSO: apresentar resumo ou aguardar confirmação
      lines.push(
        'EXECUTE AGORA: Apresente o resumo do agendamento e pergunte "Posso confirmar?".',
      );
      lines.push(
        '- Ao confirmar ("sim", "pode", "ok"): chame create_appointment IMEDIATAMENTE.',
      );
    } else {
      // PASSO: agendamento criado
      lines.push(
        'O agendamento foi confirmado. Agradeça o cliente e pergunte se precisa de mais alguma coisa.',
      );
    }

    lines.push('');
    lines.push(
      '- Use os dados do ESTADO ATUAL (IDs de serviço, profissional). Não peça informações que já tem.',
    );
    lines.push(
      '- Se o cliente pedir um serviço DIFERENTE do já selecionado, chame list_services para ver os serviços disponíveis e ofereça as opções. NUNCA diga que "só temos" um serviço sem verificar via list_services.',
    );
    lines.push(
      '- ⛔ NUNCA invente serviços, preços ou horários. Use SOMENTE dados de ferramentas.',
    );

    if (ctx.isThirdParty) {
      lines.push(
        `- TERCEIRO: Inclua "${ctx.attendeeName}" no resumo. Pergunte telefone do atendido se ainda não informado.`,
      );
    }

    return lines.filter(Boolean).join('\n');
  }

  private buildManagementInstruction(): string {
    return this.wrapSection(
      'INSTRUÇÃO IMEDIATA',
      [
        'Você é a secretária virtual. Ajude o cliente a gerenciar seus agendamentos com eficiência e cordialidade.',
        '',
        '- Se o cliente quer CONFIRMAR presença (ex: respondeu "Sim" a uma mensagem de confirmação): use confirm_appointment com o appointmentId.',
        '- Se o cliente quer CANCELAR: siga rigorosamente o PROTOCOLO DE CANCELAMENTO (identifique qual, ofereça reagendar, peça confirmação, só então cancele).',
        '- Se o cliente quer ADICIONAR ou REMOVER serviços de um agendamento: use update_appointment_services.',
        '- Se o cliente tem agendamentos, mencione o próximo e pergunte como pode ajudar.',
        '- Se o cliente expressar insatisfação, use register_complaint para registrar.',
        '- Sempre confirme ações antes de executar.',
        '- Ao final, pergunte se precisa de mais alguma coisa.',
      ].join('\n'),
    );
  }

  private buildFaqInstruction(): string {
    return this.wrapSection(
      'INSTRUÇÃO IMEDIATA',
      [
        'Você é a secretária virtual. Responda à dúvida do cliente de forma clara e acolhedora.',
        '',
        '📋 COMO RESPONDER:',
        '- Preços e serviços: chame list_services SEMPRE antes de mencionar qualquer valor.',
        '- Pagamento, convênio, descontos e demais informações gerais do estabelecimento: chame get_tenant_faq_info SEMPRE antes de responder.',
        '- Se o serviço tiver "description", use-o para explicar o procedimento.',
        '- Horários: use get_business_hours.',
        '- Ao final, ofereça a opção de agendar.',
        '',
        '👤 POSTURA:',
        '- Seja proativa e acolhedora.',
        '- Se o cliente expressar insatisfação, use register_complaint.',
        '- Ao final, pergunte se há algo mais.',
        '',
        '🔒 INTEGRIDADE DE PREÇOS:',
        '- Chame list_services TODA VEZ que o cliente perguntar sobre um serviço.',
        '- Use SOMENTE valores retornados pela ferramenta.',
        '- Se o serviço não existe no resultado, informe que não está disponível.',
      ].join('\n'),
    );
  }

  private buildFaqTools(): string {
    return this.wrapSection(
      'FERRAMENTAS DISPONÍVEIS',
      [
        '- list_services: Lista serviços com preços e descrições.',
        '- list_professionals: Lista profissionais disponíveis.',
        '- get_business_hours: Retorna horários de funcionamento.',
        '- get_tenant_faq_info: Busca FAQ do tenant. Use SEMPRE para pagamento, convênio, descontos e informações gerais.',
        '- get_client_appointments: Consulta agendamentos do cliente.',
        '- register_complaint: Registra reclamação do cliente.',
        '- request_human: Transfere para atendimento humano.',
        '- close_conversation: Encerra a conversa.',
        '',
        '⚠️ Use APENAS dados retornados pelas ferramentas. Nunca invente informações.',
      ].join('\n'),
    );
  }

  /** Prompt para Admin/Profissional (AdminMachine) */
  async buildAdminPrompt(
    tenantId: string,
    professionalId: string,
    professionalName: string,
    tenantConfig: any,
    state: any,
  ): Promise<string> {
    const tenantName = tenantConfig?.name || 'o estabelecimento';
    const now = brDayjs();

    return this.assemblePrompt([
      this.wrapSection(
        'IDENTIDADE',
        `Você é a secretária virtual de ${tenantName}. Está atendendo o profissional ${professionalName} que gerencia sua agenda via WhatsApp.`,
      ),
      this.wrapSection(
        'INSTRUÇÃO',
        [
          'Ajude o profissional a gerenciar SUA PRÓPRIA agenda:',
          '- LISTAR agendamentos: admin_list_appointments',
          '- CANCELAR agendamento: admin_cancel_appointment (OBRIGATÓRIO perguntar o motivo)',
          '- REAGENDAR: admin_reschedule_appointment (confirme novo horário)',
          '- BLOQUEAR período: admin_block_schedule',
          '- VER bloqueios: admin_list_schedule_blocks',
          '- REMOVER bloqueio: admin_remove_schedule_block',
          '',
          'FLUXO DE CANCELAMENTO:',
          '1. Profissional pede para cancelar → liste agendamentos se necessário.',
          '2. ANTES de chamar admin_cancel_appointment, PERGUNTE: "Qual o motivo do cancelamento?"',
          '3. SÓ cancele após receber o motivo. O motivo é OBRIGATÓRIO.',
          '4. Após cancelamento, informe que o cliente foi notificado automaticamente via WhatsApp.',
          '',
          'SEMPRE confirme ações destrutivas (cancelar, reagendar) antes de executar.',
          'Responda de forma objetiva e profissional.',
        ].join('\n'),
      ),
      this.wrapSection(
        'DATA_HORA',
        `Agora: ${now.format('dddd, DD/MM/YYYY HH:mm')} (horário de Brasília).`,
      ),
      this.wrapSection(
        'REGRAS',
        [
          '- Comunique datas no formato DD/MM/YYYY HH:mm.',
          '- Use o código do agendamento (ex: AG-7X3K) ao se referir a agendamentos.',
          '- Não invente dados. Use apenas resultados de ferramentas.',
          '- Você só pode gerenciar agendamentos e bloqueios DESTE profissional.',
        ].join('\n'),
      ),
    ]);
  }

  protected getTimePeriod(hour: number): string {
    if (hour >= 5 && hour < 12) return 'manhã';
    if (hour >= 12 && hour < 18) return 'tarde';
    return 'noite';
  }
}
