// src/ai-agent/claude-prompt-builder.service.ts
import { Injectable } from '@nestjs/common';
import { PipelineState } from '@prisma/client';
import { brDayjs } from '../common/utils/date';
import {
  AiPromptBuilderService,
  PromptBuildContext,
} from './ai-prompt-builder.service';
import {
  buildIdentity,
  buildInstruction,
  buildTools,
  buildRules,
  buildEstablishment,
  buildDateTime,
  buildClient,
  buildGreeting,
  buildPreExtracted,
  buildGatheringState,
  buildGatheringFlow,
  buildQualifyingState,
  buildQualifyingFlow,
  buildPresentingState,
  buildPresentingFlow,
  buildBookingState,
  buildBookingFlow,
  buildComplaint,
  buildAppointments,
  buildGreetingCore,
} from './prompt-sections';

/**
 * Prompt builder otimizado para Claude (Anthropic).
 *
 * Diferenças em relação ao builder padrão:
 * - Seções em XML tags nativas (sem conversão ===)
 * - Instruções ~50 % mais curtas — Claude segue instruções concisas com alta fidelidade
 * - Regras consolidadas em uma única seção <rules>
 * - Redução drástica de exemplos e templates verbosos
 */
@Injectable()
export class ClaudePromptBuilderService extends AiPromptBuilderService {
  private readonly leanPrompt = process.env.AI_LEAN_PROMPT !== 'false';

  // ─── helpers ───────────────────────────────────────────────────────────────

  private xml(tag: string, content: string): string {
    return `<${tag}>\n${content}\n</${tag}>`;
  }

  private optimize(content: string): string {
    if (!this.leanPrompt) return content;
    return content
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/g, ''))
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n')
      .trim();
  }

  // ─── Sales prompt ─────────────────────────────────────────────────────────

  override async buildSystemPrompt(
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
    const ctx = await this.buildSalesContext(
      tenantId,
      clientPhone,
      state,
      client,
      pipelineState,
      profCount,
      availableProfessionals,
    );

    // ── Static (cacheable — identity, rules, tools, establishment) ──
    const stat: string[] = [];
    stat.push(this.xml('identity', this.optimize(buildIdentity(ctx))));
    stat.push(this.xml('instruction', this.optimize(buildInstruction(ctx))));
    stat.push(this.xml('tools', this.optimize(buildTools(ctx))));
    stat.push(this.xml('rules', this.optimize(buildRules(ctx))));
    stat.push(
      this.xml('establishment', this.optimize(buildEstablishment(ctx))),
    );

    // ── Dynamic (changes every turn — state, flow, client, greeting) ──
    const dyn: string[] = [];
    dyn.push(this.xml('datetime', this.optimize(buildDateTime())));
    dyn.push(this.xml('client', this.optimize(buildClient(ctx))));

    if (ctx.isGreeting) {
      dyn.push(this.xml('greeting', this.optimize(buildGreeting(ctx))));
    }

    // Pre-extracted intent hints for the LLM
    const preExtracted = buildPreExtracted(ctx);
    if (preExtracted) {
      dyn.push(this.xml('pre_extracted', this.optimize(preExtracted)));
    }

    // State + Flow per pipeline stage
    switch (pipelineState) {
      case PipelineState.GATHERING:
        dyn.push(
          this.xml(
            'gathering_state',
            this.optimize(buildGatheringState(ctx, this.pipelineManager)),
          ),
        );
        dyn.push(
          this.xml(
            'gathering_flow',
            this.optimize(buildGatheringFlow(ctx, this.pipelineManager)),
          ),
        );
        break;
      case PipelineState.QUALIFYING:
        dyn.push(
          this.xml(
            'qualifying_state',
            this.optimize(buildQualifyingState(ctx)),
          ),
        );
        dyn.push(
          this.xml('qualifying_flow', this.optimize(buildQualifyingFlow())),
        );
        break;
      case PipelineState.PRESENTING:
        dyn.push(
          this.xml(
            'presenting_state',
            this.optimize(buildPresentingState(ctx)),
          ),
        );
        dyn.push(
          this.xml('presenting_flow', this.optimize(buildPresentingFlow(ctx))),
        );
        break;
      case PipelineState.BOOKING:
        dyn.push(
          this.xml('booking_state', this.optimize(buildBookingState(ctx))),
        );
        dyn.push(
          this.xml('booking_flow', this.optimize(buildBookingFlow(ctx))),
        );
        break;
    }

    const staticPart = stat.filter((x) => x?.length).join('\n\n');
    const dynamicPart = dyn.filter((x) => x?.length).join('\n\n');

    return staticPart + '\n\n<!-- CACHE_BREAK -->\n\n' + dynamicPart;
  }

  // ─── Management prompt ────────────────────────────────────────────────────

  override async buildManagementPrompt(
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

    // ── Static (cacheable) ──
    const stat: string[] = [];
    stat.push(this.xml('identity', buildIdentity(ctx)));
    stat.push(
      this.xml(
        'instruction',
        [
          'Ajude o cliente a gerenciar seus agendamentos.',
          'CANCELAR: identifique qual → ofereça reagendar → peça confirmação → cancel_appointment.',
          'REAGENDAR: get_available_slots → CONFIRME com cliente → update_appointment(appointmentId, newDatetime).',
          '⛔ REGRA ABSOLUTA: NUNCA diga "agendamento atualizado/reagendado/alterado" sem ter chamado update_appointment. A alteração SÓ existe após chamar a ferramenta.',
          '⛔ REGRA ABSOLUTA: NUNCA diga "agendamento cancelado" sem ter chamado cancel_appointment.',
          'SERVIÇOS: update_appointment_services com lista COMPLETA de serviceIds.',
          'Se tiver agendamentos, mencione o próximo e pergunte como ajudar.',
          'Insatisfação → register_complaint. Sempre confirme ações antes de executar.',
        ].join('\n'),
      ),
    );
    stat.push(this.xml('complaint', buildComplaint()));
    stat.push(
      this.xml(
        'tools',
        [
          'list_services, list_professionals, get_available_slots,',
          'update_appointment, update_appointment_services,',
          'cancel_appointment, register_complaint, close_conversation, request_human',
          '',
          'Use os IDs da seção <appointments> APENAS internamente ao chamar ferramentas. Comunique ao cliente usando o Código (ex: AG-7X3K).',
        ].join('\n'),
      ),
    );
    stat.push(this.xml('rules', buildRules(ctx)));
    stat.push(this.xml('establishment', buildEstablishment(ctx)));

    // ── Dynamic ──
    const dyn: string[] = [];
    dyn.push(this.xml('datetime', buildDateTime()));
    dyn.push(this.xml('client', buildClient(ctx)));
    dyn.push(this.xml('appointments', buildAppointments(ctx)));

    const staticPart = stat.filter((x) => x?.length).join('\n\n');
    const dynamicPart = dyn.filter((x) => x?.length).join('\n\n');

    return staticPart + '\n\n<!-- CACHE_BREAK -->\n\n' + dynamicPart;
  }

  // ─── FAQ prompt ───────────────────────────────────────────────────────────

  override async buildFaqPrompt(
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

    // ── Static (cacheable) ──
    const stat: string[] = [];
    stat.push(this.xml('identity', buildIdentity(ctx)));
    stat.push(
      this.xml(
        'instruction',
        [
          'Responda à dúvida do cliente. Preços/serviços → list_services SEMPRE antes de mencionar valores.',
          'Pagamento, convênio, descontos e informações gerais do estabelecimento → get_tenant_faq_info SEMPRE antes de responder.',
          'Horários → get_business_hours. Ao final, ofereça agendar.',
          'Insatisfação → register_complaint.',
          'Use SOMENTE valores retornados por ferramentas.',
        ].join('\n'),
      ),
    );
    stat.push(this.xml('complaint', buildComplaint()));
    stat.push(
      this.xml(
        'tools',
        [
          'list_services, list_professionals, get_business_hours,',
          'get_tenant_faq_info, get_client_appointments, register_complaint, request_human, close_conversation',
          '',
          'get_tenant_faq_info: use SEMPRE para perguntas sobre formas de pagamento, método de trabalho, descontos, convênios e informações gerais.',
          '⛔ NUNCA invente serviços, preços ou informações sem dados de ferramenta.',
        ].join('\n'),
      ),
    );
    stat.push(this.xml('rules', buildRules(ctx)));
    stat.push(this.xml('establishment', buildEstablishment(ctx)));

    // ── Dynamic ──
    const dyn: string[] = [];
    dyn.push(this.xml('datetime', buildDateTime()));
    dyn.push(this.xml('client', buildClient(ctx)));

    if (ctx.isGreeting) {
      const lines = [buildGreetingCore(ctx)];
      if (hasUpcoming && nextAppointment) {
        const d = brDayjs(nextAppointment.startAt);
        const svc = nextAppointment.services
          ?.map((sv: any) => sv.service?.name)
          .filter(Boolean)
          .join(', ');
        lines.push(
          `Contexto: tem agendamento próximo — ${svc} em ${d.format('DD/MM [às] HH[h]mm')}.`,
        );
      }
      dyn.push(this.xml('greeting', lines.join('\n')));
    }

    const staticPart = stat.filter((x) => x?.length).join('\n\n');
    const dynamicPart = dyn.filter((x) => x?.length).join('\n\n');

    return staticPart + '\n\n<!-- CACHE_BREAK -->\n\n' + dynamicPart;
  }

  // ─── Admin prompt (professional) ─────────────────────────────────────────

  override async buildAdminPrompt(
    tenantId: string,
    professionalId: string,
    professionalName: string,
    tenantConfig: any,
    state: any,
  ): Promise<string> {
    const tenantName = tenantConfig?.name || 'o estabelecimento';
    const now = brDayjs();

    const stat: string[] = [];
    stat.push(
      this.xml(
        'identity',
        `Você é a secretária virtual de ${tenantName}. Está atendendo o profissional ${professionalName} que gerencia sua agenda via WhatsApp.`,
      ),
    );
    stat.push(
      this.xml(
        'instruction',
        [
          'Ajude o profissional a gerenciar SUA PRÓPRIA agenda:',
          '- LISTAR agendamentos: admin_list_appointments',
          '- CANCELAR agendamento: admin_cancel_appointment (confirme antes)',
          '- REAGENDAR: admin_reschedule_appointment (confirme novo horário)',
          '- BLOQUEAR período: admin_block_schedule',
          '- VER bloqueios: admin_list_schedule_blocks',
          '- REMOVER bloqueio: admin_remove_schedule_block',
          '',
          'SEMPRE confirme ações destrutivas (cancelar, reagendar) antes de executar.',
          'Responda de forma objetiva e profissional.',
        ].join('\n'),
      ),
    );
    stat.push(
      this.xml(
        'tools',
        [
          'admin_list_appointments, admin_cancel_appointment,',
          'admin_reschedule_appointment, admin_block_schedule,',
          'admin_list_schedule_blocks, admin_remove_schedule_block',
          '',
          'Use o código do agendamento (ex: AG-7X3K) ao se referir a agendamentos.',
          '⛔ NUNCA invente dados. Use apenas resultados de ferramentas.',
          '⛔ Você só pode gerenciar agendamentos e bloqueios DESTE profissional.',
        ].join('\n'),
      ),
    );
    stat.push(
      this.xml(
        'rules',
        [
          '- Comunique datas no formato DD/MM/YYYY HH:mm.',
          '- Não formate como markdown (sem **, sem ##). Use texto simples e emojis.',
          '- Respostas curtas e diretas. Sem rodeios.',
        ].join('\n'),
      ),
    );

    const dyn: string[] = [];
    dyn.push(
      this.xml(
        'datetime',
        `Agora: ${now.format('dddd, DD/MM/YYYY HH:mm')} (horário de Brasília).`,
      ),
    );

    if (!state?.greeted) {
      const hour = now.hour();
      const greeting =
        hour >= 5 && hour < 12
          ? 'Bom dia'
          : hour < 18
            ? 'Boa tarde'
            : 'Boa noite';
      dyn.push(
        this.xml(
          'greeting',
          `Comece com "${greeting}, ${professionalName}! 😊" e pergunte como pode ajudar com a agenda.`,
        ),
      );
    }

    const staticPart = stat.filter((x) => x?.length).join('\n\n');
    const dynamicPart = dyn.filter((x) => x?.length).join('\n\n');

    return staticPart + '\n\n<!-- CACHE_BREAK -->\n\n' + dynamicPart;
  }

  // ─── Context builder (reuses protected resolvers from parent) ─────────────

  private async buildSalesContext(
    tenantId: string,
    clientPhone: string,
    state: any,
    client: any | undefined,
    pipelineState: PipelineState,
    profCount: number,
    availableProfessionals: {
      id: string;
      name: string;
      sex?: string | null;
      description?: string | null;
    }[],
  ): Promise<PromptBuildContext> {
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
      extractedIntent: state?.extractedIntent,
      ...(pipelineState === PipelineState.PRESENTING
        ? await this.resolveRecommendationContext(tenantId, clientPhone)
        : {}),
    };

    if (pipelineState === PipelineState.BOOKING) {
      const methods = await this.prisma.paymentMethod.findMany({
        where: { isActive: true },
        select: { id: true, name: true },
      });
      ctx.paymentMethods = methods;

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
            const lastProfessional = lastAppt.professional;
            const isStillAvailable = availableProfessionals.some(
              (p) => p.id === lastProfessional.id,
            );
            if (isStillAvailable) {
              ctx.lastProfessionalForService = lastProfessional;
            }
          }
        }
      }
    }

    return ctx;
  }
}
