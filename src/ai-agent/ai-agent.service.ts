// src/ai-agent/ai-agent.service.ts
import {
  Injectable,
  Inject,
  Optional,
  forwardRef,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { PusherService } from '../chat/pusher.service';
import { IntentRouterService } from './router/intent-router.service';
import {
  IAgentMachine,
  IntentType,
  MachineContext,
} from './machines/machine.interface';
import { SalesMachineService } from './machines/sales.machine';
import {
  SimulateMessageDto,
  SimulationResponseDto,
} from './dto/simulation.dto';
import { brDayjs } from '../common/utils/date';
import OpenAI, { toFile } from 'openai';
import { randomUUID } from 'crypto';
import axios from 'axios';
import { ManagementMachineService } from './machines/management.machine';
import { FaqMachineService } from './machines/faq.machine';
import { AdminMachineService } from './machines/admin.machine';
import { ContentGuardService } from './guards/content-guard.service';
import { ResponseValidatorService } from './guards/response-validator.service';
import { BusinessProfileResolver } from './profiles/business-profile.resolver';
import { AiUsageService } from './ai-usage.service';
import { AiToolExecutorService } from './ai-tool-executor.service';
import { PipelineManagerService } from './pipeline-manager.service';
import { AiRuntimeKeysService } from './ai-runtime-keys.service';
import { AiTurnReducerService } from './ai-turn-reducer.service';
import { AiObservabilityService } from './ai-observability.service';
import { LlmGatewayService } from './llm';
import { MastraOrchestratorService } from '../mastra/mastra-orchestrator.service';

@Injectable()
export class AiAgentService {
  private readonly logger = new Logger(AiAgentService.name);
  private machines: Map<IntentType, IAgentMachine> = new Map();
  private readonly debounceDelayMs: number;

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    @Inject(forwardRef(() => WhatsappService))
    private whatsapp: WhatsappService,
    private pusherService: PusherService,
    private intentRouter: IntentRouterService,
    private salesMachine: SalesMachineService,
    private managementMachine: ManagementMachineService,
    private faqMachine: FaqMachineService,
    private adminMachine: AdminMachineService,
    private contentGuard: ContentGuardService,
    private responseValidator: ResponseValidatorService,
    private profileResolver: BusinessProfileResolver,
    private llmGateway: LlmGatewayService,
    private aiUsageService: AiUsageService,
    private toolExecutor: AiToolExecutorService,
    private pipelineManager: PipelineManagerService,
    private aiRuntimeKeys: AiRuntimeKeysService,
    private aiTurnReducer: AiTurnReducerService,
    private aiObservability: AiObservabilityService,
    private configService: ConfigService,
    @Optional()
    @Inject('MASTRA_ORCHESTRATOR')
    private mastraOrchestrator: MastraOrchestratorService | null,
  ) {
    this.machines.set(IntentType.NEW_SALES, this.salesMachine);
    this.machines.set(IntentType.MANAGE_APPOINTMENT, this.managementMachine);
    this.machines.set(IntentType.FAQ_SUPPORT, this.faqMachine);
    this.machines.set(IntentType.ADMIN_COMMAND, this.adminMachine);
    this.debounceDelayMs = parseInt(
      this.configService.get('DEBOUNCE_DELAY_MS') || '6500',
      10,
    );
  }

  // ── Message Processing ──

  // ── PRESENCE UPDATE: rastrear quando o cliente está digitando ──
  async handlePresenceUpdate(from: string, status: string): Promise<void> {
    const key = this.aiRuntimeKeys.typing(from);
    const legacyKey = this.aiRuntimeKeys.legacyTyping(from);
    this.logger.debug(
      `[PresenceUpdate] from=${from} status=${status} → ${status === 'composing' || status === 'recording' ? 'SET typing' : 'DEL typing'}`,
    );
    if (status === 'composing' || status === 'recording') {
      await this.redis.set(key, '1', 15);
      await this.redis.set(legacyKey, '1', 15);
    } else {
      await this.redis.del(key);
      await this.redis.del(legacyKey);
    }
  }

  async processMessage(params: {
    from: string;
    text: string;
    phoneNumberId?: string;
    instanceName?: string;
    pushName?: string;
    isTranscribed?: boolean;
    receivedAt?: Date;
    messageId?: string;
    remoteJid?: string;
  }): Promise<void> {
    const { from, text, messageId, remoteJid, instanceName } = params;
    const pendingKey = this.aiRuntimeKeys.pendingMessages(from);
    const debounceKey = this.aiRuntimeKeys.debounceCount(from);
    const lockKey = this.aiRuntimeKeys.lock(from);
    const legacyLockKey = this.aiRuntimeKeys.legacyLock(from);
    const lastMsgKey = this.aiRuntimeKeys.lastMessage(from);
    const legacyLastMsgKey = this.aiRuntimeKeys.legacyLastMessage(from);

    // Dedupe por ID da mensagem recebida (webhook replay), sem bloquear
    // mensagens diferentes com mesmo texto em turnos distintos.
    if (messageId) {
      const inboundMessageKey = this.aiRuntimeKeys.inboundMessageId(
        from,
        messageId,
      );
      const isNewInboundMessage = await this.redis.setNX(
        inboundMessageKey,
        '1',
        24 * 60 * 60,
      );
      if (!isNewInboundMessage) {
        this.logger.debug(
          `[Idempotency] Duplicate inbound message suppressed for ${from} (messageId=${messageId})`,
        );
        return;
      }
    }

    // Sempre enfileirar a mensagem
    await this.redis.rpush(pendingKey, text);

    // Armazenar dados da última mensagem para quoted reply
    if (messageId && remoteJid) {
      await this.redis.set(
        lastMsgKey,
        JSON.stringify({ id: messageId, remoteJid, text }),
        300,
      );
      await this.redis.set(
        legacyLastMsgKey,
        JSON.stringify({ id: messageId, remoteJid, text }),
        300,
      );
    }

    // Se a IA está processando uma resposta, a mensagem fica na fila
    // e será processada automaticamente ao final do ciclo atual
    if (
      (await this.redis.get(lockKey)) ||
      (await this.redis.get(legacyLockKey))
    ) {
      this.logger.debug(`🔒 [Debounce] ${from}: message queued (lock active)`);
      return;
    }

    // Debounce: acumula mensagens que chegam em sequência
    const currentCount = await this.redis.incr(debounceKey);
    await this.redis.expire(debounceKey, 30);

    await this.sleep(this.debounceDelayMs);

    const lastCount = await this.redis.get(debounceKey);
    if (currentCount.toString() !== lastCount) return;

    // Esperar enquanto o cliente ainda estiver digitando (máx 30s)
    for (let i = 0; i < 15; i++) {
      const isTyping =
        (await this.redis.get(this.aiRuntimeKeys.typing(from))) ||
        (await this.redis.get(this.aiRuntimeKeys.legacyTyping(from)));
      if (!isTyping) break;
      this.logger.debug(`⏳ [Debounce] ${from}: user still typing, waiting...`);
      await this.sleep(2000);
    }

    // Enviar "digitando" somente DEPOIS que o cliente parou de digitar
    await this.whatsapp.sendPresence(
      from,
      'composing',
      5000,
      undefined,
      instanceName,
    );

    // Coletar todas as mensagens pendentes e processar como lote
    await this.collectAndProcess(from, params);
  }

  private async collectAndProcess(from: string, params: any): Promise<void> {
    const pendingKey = this.aiRuntimeKeys.pendingMessages(from);
    const legacyPendingKey = this.aiRuntimeKeys.legacyPendingMessages(from);
    const debounceKey = this.aiRuntimeKeys.debounceCount(from);
    const legacyDebounceKey = this.aiRuntimeKeys.legacyDebounceCount(from);
    const typingKey = this.aiRuntimeKeys.typing(from);
    const legacyTypingKey = this.aiRuntimeKeys.legacyTyping(from);

    let messages = await this.redis.lrange(pendingKey, 0, -1);
    if (messages.length === 0) {
      messages = await this.redis.lrange(legacyPendingKey, 0, -1);
    }
    if (messages.length === 0) return;

    await this.redis.del(pendingKey);
    await this.redis.del(legacyPendingKey);
    await this.redis.del(debounceKey);
    await this.redis.del(legacyDebounceKey);
    await this.redis.del(typingKey);
    await this.redis.del(legacyTypingKey);

    return this.processConversation({ ...params, text: messages.join('\n') });
  }

  private async processConversation({
    from,
    text,
    phoneNumberId,
    instanceName,
    pushName,
    isTranscribed = false,
    receivedAt,
  }: any): Promise<void> {
    const lockKey = this.aiRuntimeKeys.lock(from);
    const lockToken = randomUUID();

    // Usar setNX para aquisição atômica do lock (evita race condition)
    const lockAcquired = await this.redis.setNX(lockKey, lockToken, 60);
    if (!lockAcquired) {
      this.logger.debug(
        `🔒 [processConversation] ${from}: lock NOT acquired, skipping`,
      );
      return;
    }

    let resolvedTenantId: string | undefined;
    let resolvedInstanceName: string | undefined = instanceName;

    try {
      // 1. Tentar pelo nome da instância Evolution (cada tenant tem a sua)
      let tenant = instanceName
        ? await this.prisma.tenant.findFirst({
            where: { evolutionInstanceName: instanceName },
          })
        : null;

      // 2. Fallback: tentar pelo whatsappNumberId (legado)
      if (!tenant && phoneNumberId) {
        tenant = await this.prisma.tenant.findFirst({
          where: { whatsappNumberId: phoneNumberId },
        });
      }

      // 3. Fallback: tentar pelo telefone do cliente
      if (!tenant) {
        tenant = await this.prisma.tenant.findFirst({
          where: { clients: { some: { phone: from } } },
        });
      }

      if (!tenant) {
        this.logger.warn(
          `⚠️ Tenant não encontrado para instance=${instanceName}, phoneNumberId=${phoneNumberId}, from=${from}. Mensagem ignorada.`,
        );
        return;
      }

      resolvedTenantId = tenant.id;
      resolvedInstanceName =
        instanceName || tenant.evolutionInstanceName || undefined;

      // ── PROFESSIONAL DETECTION: verificar se quem manda é um profissional com permissão ──
      const adminProfessional = await this.prisma.professional.findFirst({
        where: {
          tenantId: tenant.id,
          phone: from,
          canManageViaWhatsapp: true,
          isActive: true,
          deletedAt: null,
        },
        select: { id: true, name: true },
      });

      const sanitizedPushName = pushName ? this.sanitizeName(pushName) : from;

      // ── Se for profissional admin, NÃO criar/atualizar registro de cliente ──
      let client: any = null;
      if (!adminProfessional) {
        client = await this.prisma.client.upsert({
          where: { tenantId_phone: { tenantId: tenant.id, phone: from } },
          create: {
            tenantId: tenant.id,
            phone: from,
            name: pushName ? `WA Profile: ${sanitizedPushName}` : from,
            source: 'whatsapp',
          },
          update: {},
          include: { answers: true },
        });
      } else {
        // Para admin, buscar cliente existente (se houver) sem criar
        client = await this.prisma.client.findUnique({
          where: { tenantId_phone: { tenantId: tenant.id, phone: from } },
          include: { answers: true },
        });
      }

      let conversation = await this.prisma.conversation.upsert({
        where: {
          tenantId_clientPhone: { tenantId: tenant.id, clientPhone: from },
        },
        create: {
          tenantId: tenant.id,
          clientPhone: from,
          clientName: client.name,
          status: 'BOT',
          lastMessageAt: new Date(),
        },
        update: {
          lastMessageAt: new Date(),
        },
      });

      // Reabrir conversas encerradas (ABANDONED, OPT_OUT, CLOSED) quando o cliente manda mensagem
      if (['ABANDONED', 'OPT_OUT', 'CLOSED'].includes(conversation.status)) {
        conversation = await this.prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            status: 'BOT',
            closedAt: null,
            closedReason: null,
            pipelineState: 'GATHERING',
          },
        });
        // Limpar estado anterior para recomeçar o fluxo
        for (const key of this.aiRuntimeKeys.allSessionStateKeys(
          tenant.id,
          from,
        )) {
          await this.redis.del(key);
        }
      }

      // Salvar mensagem do usuário (primeiro batch)
      await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          direction: 'INBOUND',
          content: text,
          isFromBot: false,
          isTranscribed,
          sentAt: receivedAt ?? new Date(),
        },
      });

      if (conversation.status === 'HUMAN') {
        this.pusherService.emitToTenant(tenant.id, 'new_message', {
          conversationId: conversation.id,
          message: { content: text, direction: 'INBOUND' },
        });
        return;
      }

      // Cenários críticos fora do escopo da IA: escalar para humano sem usar LLM.
      if (!adminProfessional) {
        const forcedEscalation = this.detectForcedHumanEscalation(text);
        if (forcedEscalation) {
          this.logger.warn(
            `[HumanEscalation] Forced escalation triggered for ${from}: ${forcedEscalation.reason}`,
          );

          await this.escalateToHumanAndReply({
            tenantId: tenant.id,
            from,
            conversationId: conversation.id,
            reason: forcedEscalation.reason,
            customerMessage: forcedEscalation.customerMessage,
            resolvedInstanceName,
          });

          return;
        }
      }

      const tenantCacheKey = this.aiRuntimeKeys.tenantCache(tenant.id);
      const legacyTenantCacheKey = this.aiRuntimeKeys.legacyTenantCache(
        tenant.id,
      );
      let cachedTenantJson = await this.redis.get(tenantCacheKey);
      if (!cachedTenantJson) {
        cachedTenantJson = await this.redis.get(legacyTenantCacheKey);
      }
      let tenantConfig: any;

      if (!cachedTenantJson) {
        this.logger.debug(
          `Cache miss for tenant ${tenant.id}. Fetching from DB...`,
        );
        const fullTenant = await this.prisma.tenant.findUnique({
          where: { id: tenant.id },
          include: {
            businessType: { include: { category: true } },
            aiConfig: { include: { questions: { orderBy: { order: 'asc' } } } },
          },
        });
        tenantConfig = fullTenant;
        await this.redis.set(tenantCacheKey, JSON.stringify(fullTenant), 300);
        await this.redis.set(
          legacyTenantCacheKey,
          JSON.stringify(fullTenant),
          300,
        );
      } else {
        tenantConfig = JSON.parse(cachedTenantJson);
      }

      // ── CONTENT GUARD: Filtro pré-LLM ──
      const guardResult = this.contentGuard.classify(text, tenantConfig?.name);
      if (guardResult.type === 'BLOCKED' || guardResult.type === 'DEFLECT') {
        const guardResponse = guardResult.response || 'Como posso ajudar?';
        await this.prisma.message.create({
          data: {
            conversationId: conversation.id,
            direction: 'OUTBOUND',
            content: guardResponse,
            isFromBot: true,
            sentAt: new Date(),
          },
        });
        await this.whatsapp.sendText(
          from,
          guardResponse,
          tenant.id,
          conversation.id,
        );
        return;
      }

      // Perguntas de FAQ só podem ser respondidas quando há cobertura ativa no tenant_faq_infos.
      if (!adminProfessional) {
        const faqCoverageEscalation =
          await this.detectFaqWithoutCoverageEscalation(tenant.id, text);
        if (faqCoverageEscalation) {
          this.logger.warn(
            `[HumanEscalation] FAQ coverage escalation for ${from}: ${faqCoverageEscalation.reason}`,
          );

          await this.escalateToHumanAndReply({
            tenantId: tenant.id,
            from,
            conversationId: conversation.id,
            reason: faqCoverageEscalation.reason,
            customerMessage: faqCoverageEscalation.customerMessage,
            resolvedInstanceName,
          });

          return;
        }
      }

      // ── RESOLVE BUSINESS PROFILE ──
      const profile = this.profileResolver.resolve(tenantConfig);

      const upcomingCount = await this.prisma.appointment.count({
        where: {
          clientId: client.id,
          status: { in: ['SCHEDULED', 'CONFIRMED'] },
          startAt: { gte: new Date() },
        },
      });
      const hasUpcoming = upcomingCount > 0;

      const globalStateKey = this.aiRuntimeKeys.globalState(tenant.id, from);
      const legacyGlobalStateKey = this.aiRuntimeKeys.legacyGlobalState(
        tenant.id,
        from,
      );
      const historyKey = this.aiRuntimeKeys.history(tenant.id, from);
      const legacyHistoryKey = this.aiRuntimeKeys.legacyHistory(
        tenant.id,
        from,
      );

      const rawGlobalState = await this.redis.get(globalStateKey);
      const rawLegacyGlobalState = rawGlobalState
        ? null
        : await this.redis.get(legacyGlobalStateKey);
      let globalState = rawGlobalState
        ? JSON.parse(rawGlobalState)
        : rawLegacyGlobalState
          ? JSON.parse(rawLegacyGlobalState)
          : {
              activeIntent: hasUpcoming
                ? IntentType.FAQ_SUPPORT
                : IntentType.NEW_SALES,
              machinesState: {},
            };

      // ── RESET DE SAUDAÇÃO POR INATIVIDADE ──
      // Se a última interação foi há mais de 30 min, o cliente provavelmente
      // está iniciando uma nova conversa — resetar greeted para saudar novamente.
      if (globalState.greeted && globalState.lastInteractionAt) {
        const gapMs =
          Date.now() - new Date(globalState.lastInteractionAt).getTime();
        const GREETING_RESET_MS = 30 * 60 * 1000; // 30 minutos
        if (gapMs > GREETING_RESET_MS) {
          this.logger.debug(
            `[Greeting] Resetting greeted flag — ${Math.round(gapMs / 60000)}min since last interaction`,
          );
          globalState.greeted = false;
          // Resetar em todas as machines também
          for (const key of Object.keys(globalState.machinesState || {})) {
            if (globalState.machinesState[key]?.greeted) {
              globalState.machinesState[key].greeted = false;
            }
          }
        }
      }
      globalState.lastInteractionAt = new Date().toISOString();

      const rawHistory = await this.redis.get(historyKey);
      const rawLegacyHistory = rawHistory
        ? null
        : await this.redis.get(legacyHistoryKey);
      const history = rawHistory
        ? JSON.parse(rawHistory)
        : rawLegacyHistory
          ? JSON.parse(rawLegacyHistory)
          : [];

      // ── CONFIRMAÇÃO PENDENTE (24h) ──
      // Se a AutomationService enviou uma confirmação e o cliente está respondendo,
      // redirecionar para MANAGE_APPOINTMENT com contexto da mensagem original.
      const pendingConfKey = this.aiRuntimeKeys.pendingConfirmation(
        tenant.id,
        from,
      );
      const legacyPendingConfKey = this.aiRuntimeKeys.legacyPendingConfirmation(
        tenant.id,
        from,
      );
      const rawPendingConf =
        (await this.redis.get(pendingConfKey)) ||
        (await this.redis.get(legacyPendingConfKey));
      if (rawPendingConf) {
        const pendingConf = JSON.parse(rawPendingConf);
        globalState.activeIntent = IntentType.MANAGE_APPOINTMENT;
        globalState.pendingConfirmation = pendingConf;
        // Injetar mensagem de confirmação no histórico para que a IA tenha contexto
        if (history.length === 0) {
          history.push({ role: 'assistant', content: pendingConf.message });
        }
        await this.redis.del(pendingConfKey);
        await this.redis.del(legacyPendingConfKey);
        this.logger.debug(
          `[Confirmation] Pending confirmation detected for appointment ${pendingConf.appointmentId}. Routing to MANAGE_APPOINTMENT.`,
        );
      }

      // ══════════════════════════════════════════════════════════════
      // BATCH-SUPPRESSION LOOP
      // Processa a IA, mas ANTES de enviar a resposta, verifica se
      // novas mensagens chegaram. Se sim, suprime a resposta (mantém
      // no histórico como contexto) e re-processa com as novas msgs.
      // Apenas a ÚLTIMA resposta é enviada ao WhatsApp.
      // ══════════════════════════════════════════════════════════════
      let currentText = text;
      let finalResponse = '';
      let lastResult: any = null;
      const MAX_BATCH_CYCLES = 3;

      for (let cycle = 0; cycle < MAX_BATCH_CYCLES; cycle++) {
        const turnStartedAt = Date.now();
        const turnId = randomUUID();
        history.push({ role: 'user', content: currentText });

        const intentBefore = globalState.activeIntent;
        const reduced = await this.aiTurnReducer.reduceIntent({
          currentText,
          history,
          currentIntent: globalState.activeIntent,
          salesPipelineState:
            globalState.machinesState[IntentType.NEW_SALES]?.pipelineState,
          hasUpcoming,
          profile,
          adminBypass: !!adminProfessional,
        });
        globalState.activeIntent = reduced.activeIntent;

        const activeMachine =
          this.machines.get(globalState.activeIntent) || this.salesMachine;
        let machineState =
          globalState.machinesState[globalState.activeIntent] || {};

        const stageValidation =
          this.aiTurnReducer.validateMachineStateForIntent(
            machineState,
            globalState.activeIntent,
          );
        if (stageValidation.corrected) {
          this.logger.warn(
            `[AiAgent] Intent↔Stage mismatch: ${machineState.pipelineState} invalid for ${globalState.activeIntent}. Resetting to ${stageValidation.validatedStage}.`,
          );
          machineState = stageValidation.machineState;
          globalState.machinesState[globalState.activeIntent] = machineState;
          await this.aiObservability.incrMetric(
            tenant.id,
            'intent_stage_corrections',
          );
        }

        // Sincronizar greeted: flag global é a fonte da verdade.
        // Garante que troca de intent nunca perde o estado de saudação.
        machineState.greeted = !!globalState.greeted;

        const context: MachineContext = {
          tenantId: tenant.id,
          clientPhone: from,
          clientData: client,
          tenantConfig,
          hasUpcoming,
          history,
          state: machineState,
          professionalId: adminProfessional?.id,
        };

        this.logger.debug(
          `[Router] Delegating to: ${globalState.activeIntent}${cycle > 0 ? ` (batch cycle ${cycle + 1})` : ''}`,
        );

        // ── LIMIT CHECK: verificar se o tenant excedeu o grace period ──
        const limitResult = await this.aiUsageService.checkLimit(tenant.id);
        if (!limitResult.allowed) {
          this.logger.warn(
            `[AiAgent] Tenant ${tenant.id} exceeded AI usage grace limit. Blocking.`,
          );
          finalResponse =
            'No momento estamos com um alto volume de atendimentos. ' +
            'Por favor, entre em contato diretamente com o estabelecimento. 🙏';
          break;
        }

        const useMastra =
          this.mastraOrchestrator &&
          this.configService.get('AI_AGENT_MODE') === 'mastra';

        const result = useMastra
          ? await this.mastraOrchestrator!.process(
              context,
              globalState.activeIntent,
            )
          : await activeMachine.process(context);

        // ── TRACK USAGE: registrar consumo de tokens ──
        if (result.usage && result.usage.llmCalls > 0) {
          this.aiUsageService
            .trackUsage({
              tenantId: tenant.id,
              conversationId: conversation.id,
              model: this.resolveTrackedLlmModel(),
              usage: result.usage,
              stage:
                result.updatedState?.pipelineState ?? globalState.activeIntent,
              machineType: globalState.activeIntent,
            })
            .catch((err) =>
              this.logger.error(
                `[AiAgent] Failed to track usage: ${err.message}`,
              ),
            );
        }

        globalState.machinesState[globalState.activeIntent] =
          result.updatedState;
        // greeted será setado APÓS o batch loop — só quando a resposta for
        // de fato enviada ao cliente. Setar aqui causava o bug de
        // saudação perdida quando a resposta era suprimida por batch.
        lastResult = result;

        finalResponse = result.finalResponse || 'Desculpe, não entendi.';

        await this.aiObservability.logTurnEvent({
          tenantId: tenant.id,
          conversationId: conversation.id,
          phone: from,
          turnId,
          cycle: cycle + 1,
          machineType: globalState.activeIntent,
          intentBefore,
          intentAfter: globalState.activeIntent,
          stageBefore: machineState?.pipelineState,
          stageAfter: result.updatedState?.pipelineState,
          inputText: currentText,
          finalResponse,
          toolsCalled: result.toolCallsMade || [],
          latencyMs: Date.now() - turnStartedAt,
          status: 'OK',
        });

        // ── INJEÇÃO AUTOMÁTICA DE ENDEREÇO (somente se agendamento criado com sucesso) ──
        if (
          result.toolCallsMade.includes('create_appointment') &&
          result.updatedState?.hasConfirmedSummary
        ) {
          const addressParts = [
            tenant.address,
            tenant.addressNumber,
            tenant.addressComplement,
            tenant.neighborhood,
            tenant.city,
            tenant.state,
          ].filter(Boolean);

          const addressStr = addressParts.join(', ');
          const label =
            profile.establishmentLabel.charAt(0).toUpperCase() +
            profile.establishmentLabel.slice(1);

          if (addressStr) {
            finalResponse += `\n\n📍 *Endereço d${profile.article} ${label}:*\n${addressStr}`;
            if (tenant.googleMapsUrl) {
              finalResponse += `\n\n🗺️ *Como chegar:*\n${tenant.googleMapsUrl}`;
            }
          }
        }

        // ── RESPONSE VALIDATOR ──
        const validatedResponse = this.responseValidator.validate(
          finalResponse,
          {
            tenantName: tenantConfig?.name,
            allowedUrls: tenantConfig?.googleMapsUrl
              ? [tenantConfig.googleMapsUrl]
              : [],
            isFirstResponse: !globalState.greeted,
            enforceGreeting: true,
            maxTimeOptions: 6,
            latestUserText: currentText,
          },
        );
        finalResponse = validatedResponse.content;

        // ── GUARD: Garantir que NUNCA enviamos resposta vazia ──
        if (!finalResponse?.trim()) {
          this.logger.warn(
            `[Vacuum Guard] Empty response detected for ${from}. Injecting fallback.`,
          );
          finalResponse =
            'Desculpe, tive um problema ao processar sua solicitação. Pode repetir, por favor?';
        }

        // Adicionar resposta ao histórico (mesmo que seja suprimida)
        history.push({ role: 'assistant', content: finalResponse });

        // ── VERIFICAR MENSAGENS PENDENTES ──
        // Aguardar brevemente para capturar mensagens trailing
        await this.sleep(2500);

        // Verificar se o cliente ainda está digitando (esperar até 6s adicionais)
        for (let i = 0; i < 3; i++) {
          const isTyping =
            (await this.redis.get(this.aiRuntimeKeys.typing(from))) ||
            (await this.redis.get(this.aiRuntimeKeys.legacyTyping(from)));
          if (!isTyping) break;
          this.logger.debug(
            `⏳ [Batch] ${from}: user still typing, waiting...`,
          );
          await this.sleep(2000);
        }

        let pendingMessages = await this.redis.lrange(
          this.aiRuntimeKeys.pendingMessages(from),
          0,
          -1,
        );
        if (pendingMessages.length === 0) {
          pendingMessages = await this.redis.lrange(
            this.aiRuntimeKeys.legacyPendingMessages(from),
            0,
            -1,
          );
        }

        if (pendingMessages.length === 0) {
          break; // Nenhuma mensagem pendente → enviar esta resposta
        }

        // Mensagens pendentes encontradas → SUPRIMIR resposta atual
        this.logger.debug(
          `🔄 [Batch] ${from}: suppressing response (cycle ${cycle + 1}), ${pendingMessages.length} new messages pending`,
        );
        await this.aiObservability.incrMetric(tenant.id, 'batch_suppressed');

        // Limpar fila
        await this.redis.del(this.aiRuntimeKeys.pendingMessages(from));
        await this.redis.del(this.aiRuntimeKeys.legacyPendingMessages(from));
        await this.redis.del(this.aiRuntimeKeys.debounceCount(from));
        await this.redis.del(this.aiRuntimeKeys.legacyDebounceCount(from));

        // Preparar próximo batch
        currentText = pendingMessages.join('\n');

        // Salvar mensagens inbound no DB
        await this.prisma.message.create({
          data: {
            conversationId: conversation.id,
            direction: 'INBOUND',
            content: currentText,
            isFromBot: false,
            sentAt: new Date(),
          },
        });

        // Atualizar dados do cliente (tools podem ter alterado)
        client = (await this.prisma.client.findUnique({
          where: { id: client.id },
          include: { answers: true },
        })) as any;

        // Estender TTL do lock
        await this.redis.set(lockKey, lockToken, 60);
      }

      // ══════════════════════════════════════════════════════════════
      // ENVIAR APENAS A RESPOSTA FINAL
      // ══════════════════════════════════════════════════════════════

      // Marcar como saudado SOMENTE agora — a resposta vai ser enviada.
      // Antes isso era feito dentro do batch loop, o que causava o bug de
      // saudação perdida quando a resposta era suprimida por mensagens pendentes.
      globalState.greeted = true;
      if (lastResult?.updatedState) {
        lastResult.updatedState.greeted = true;
      }

      await this.redis.set(globalStateKey, JSON.stringify(globalState), 86400);
      await this.redis.set(
        legacyGlobalStateKey,
        JSON.stringify(globalState),
        86400,
      );
      await this.redis.set(
        historyKey,
        JSON.stringify(history.slice(-30)),
        86400,
      );
      await this.redis.set(
        legacyHistoryKey,
        JSON.stringify(history.slice(-30)),
        86400,
      );

      // Salvar mensagem do Bot
      const botMessage = await this.prisma.message.create({
        data: {
          conversationId: conversation.id,
          direction: 'OUTBOUND',
          content: finalResponse,
          isFromBot: true,
          sentAt: new Date(),
        },
      });

      // Atualizar conversa com pipelineState e ultima mensagem
      await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          pipelineState:
            lastResult?.updatedState?.pipelineState ||
            conversation.pipelineState,
          stateVersion: { increment: 1 },
          lastDecisionId: randomUUID(),
          lastMessageAt: new Date(),
        },
      });

      const refreshedConversation = await this.prisma.conversation.findUnique({
        where: { id: conversation.id },
        select: { stateVersion: true },
      });

      await this.aiObservability.snapshotState({
        tenantId: tenant.id,
        conversationId: conversation.id,
        phone: from,
        turnId: randomUUID(),
        stateVersion: refreshedConversation?.stateVersion || 0,
        globalState,
        history: history.slice(-30),
      });

      // Emitir via WebSocket
      this.pusherService.emitToTenant(tenant.id, 'new_message', {
        conversationId: conversation.id,
        message: botMessage,
      });

      // ── QUOTED REPLY: recuperar dados da última mensagem do cliente ──
      let quotedInfo: {
        id: string;
        remoteJid: string;
        text: string;
      } | null = null;
      const lastMsgRaw =
        (await this.redis.get(this.aiRuntimeKeys.lastMessage(from))) ||
        (await this.redis.get(this.aiRuntimeKeys.legacyLastMessage(from)));
      if (lastMsgRaw) {
        try {
          quotedInfo = JSON.parse(lastMsgRaw);
        } catch {
          // ignore parse errors
        }
        await this.redis.del(this.aiRuntimeKeys.lastMessage(from));
        await this.redis.del(this.aiRuntimeKeys.legacyLastMessage(from));
      }

      // ── MULTI-MESSAGE: dividir resposta pelo separador ──
      const messageParts = finalResponse
        .split(/\n---\n/)
        .map((p) => p.trim())
        .filter(Boolean);

      const totalDelay = this.calculateTypingDelay(finalResponse);
      await this.whatsapp.sendPresence(
        from,
        'composing',
        totalDelay,
        tenant.id,
      );
      await this.sleep(totalDelay);

      // Enviar primeira mensagem com quoted reply, demais sem
      for (let i = 0; i < messageParts.length; i++) {
        const quoted =
          i === 0 && quotedInfo
            ? {
                key: {
                  id: quotedInfo.id,
                  fromMe: false,
                  remoteJid: quotedInfo.remoteJid,
                },
                message: { conversation: quotedInfo.text },
              }
            : undefined;

        await this.whatsapp.sendText(
          from,
          messageParts[i],
          tenant.id,
          conversation.id,
          quoted,
          undefined,
          { skipPersistence: true },
        );

        // Pequena pausa entre mensagens múltiplas
        if (i < messageParts.length - 1) {
          await this.sleep(800);
        }
      }
    } catch (error: any) {
      this.logger.error(
        `Error processing message from ${from}: ${error.message}`,
      );
      // Enviar mensagem de fallback para que o cliente não fique no vácuo
      try {
        await this.whatsapp.sendText(
          from,
          'Desculpe, tive um problema ao processar sua mensagem. Pode repetir, por favor? 😊',
          resolvedTenantId,
          undefined,
          undefined,
          resolvedInstanceName,
        );
      } catch (sendErr: any) {
        this.logger.error(
          `Failed to send fallback message to ${from}: ${sendErr.message}`,
        );
      }
    } finally {
      await this.redis.delIfValue(lockKey, lockToken);
      await this.redis.del(this.aiRuntimeKeys.legacyLock(from));

      // Safety net: mensagens que chegaram no instante final
      try {
        let leftover = await this.redis.lrange(
          this.aiRuntimeKeys.pendingMessages(from),
          0,
          -1,
        );
        if (leftover.length === 0) {
          leftover = await this.redis.lrange(
            this.aiRuntimeKeys.legacyPendingMessages(from),
            0,
            -1,
          );
        }
        if (leftover.length > 0) {
          this.logger.debug(
            `📨 [SafetyDrain] ${leftover.length} messages found after lock release for ${from}`,
          );
          await this.aiObservability.incrMetric(
            resolvedTenantId || 'unknown',
            'safety_drain_runs',
          );
          await this.sleep(2500);
          await this.collectAndProcess(from, {
            from,
            phoneNumberId,
            instanceName: resolvedInstanceName,
            pushName,
            isTranscribed: false,
            receivedAt: new Date(),
          });
        }
      } catch (drainErr: any) {
        this.logger.error(
          `[SafetyDrain] Error draining messages for ${from}: ${drainErr.message}`,
        );
      }
    }
  }

  // ── Simulation ──

  async processSimulation(
    tenantId: string,
    dto: SimulateMessageDto,
  ): Promise<SimulationResponseDto> {
    const { message, reset } = dto;
    // Generate a new UUID for each new conversation (reset) or when no sessionId provided
    const sessionId = reset || !dto.sessionId ? randomUUID() : dto.sessionId;
    const simPhone = `sim_${sessionId}`;
    const globalStateKey = `sim:globalState:${tenantId}:${sessionId}`;
    const historyKey = `sim:history:${tenantId}:${sessionId}`;

    if (reset) {
      // Return a fresh session ID without clearing old Redis data (it expires in 24h)
      return {
        response: '',
        pipelineState: 'GATHERING',
        sessionId,
        collectedData: { name: null, answers: [] },
      };
    }

    const rawGlobalState = await this.redis.get(globalStateKey);
    let globalState = rawGlobalState
      ? JSON.parse(rawGlobalState)
      : {
          activeIntent: IntentType.NEW_SALES,
          machinesState: {},
        };

    const rawHistory = await this.redis.get(historyKey);
    const history = rawHistory ? JSON.parse(rawHistory) : [];
    history.push({ role: 'user', content: message });

    const tenantCacheKey = this.aiRuntimeKeys.tenantCache(tenantId);
    const legacyTenantCacheKey = this.aiRuntimeKeys.legacyTenantCache(tenantId);
    let cachedTenantJson = await this.redis.get(tenantCacheKey);
    if (!cachedTenantJson) {
      cachedTenantJson = await this.redis.get(legacyTenantCacheKey);
    }
    let tenantConfig: any;

    if (!cachedTenantJson) {
      const fullTenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        include: {
          businessType: { include: { category: true } },
          aiConfig: { include: { questions: { orderBy: { order: 'asc' } } } },
        },
      });
      tenantConfig = fullTenant;
      await this.redis.set(tenantCacheKey, JSON.stringify(fullTenant), 300);
      await this.redis.set(
        legacyTenantCacheKey,
        JSON.stringify(fullTenant),
        300,
      );
    } else {
      tenantConfig = JSON.parse(cachedTenantJson);
    }

    const simProfile = this.profileResolver.resolve(tenantConfig);

    // Criar/atualizar cliente simulado real no DB para que as tools funcionem
    const simClient = await this.prisma.client.upsert({
      where: { tenantId_phone: { tenantId, phone: simPhone } },
      create: {
        tenantId,
        phone: simPhone,
        name: simPhone,
        source: 'simulation',
      },
      update: {},
      include: { answers: true },
    });

    const newIntent = await this.intentRouter.determineIntent(
      message,
      history,
      globalState.activeIntent,
      globalState.machinesState[IntentType.NEW_SALES]?.pipelineState,
      false,
      simProfile,
    );
    globalState.activeIntent = newIntent;

    const activeMachine =
      this.machines.get(globalState.activeIntent) || this.salesMachine;
    const machineState =
      globalState.machinesState[globalState.activeIntent] || {};

    const context: MachineContext = {
      tenantId,
      clientPhone: simPhone,
      clientData: simClient,
      tenantConfig,
      hasUpcoming: false,
      history,
      state: machineState,
      isSimulation: true,
    };

    const result = await activeMachine.process(context);

    globalState.machinesState[globalState.activeIntent] = result.updatedState;
    history.push({ role: 'assistant', content: result.finalResponse });

    await this.redis.set(globalStateKey, JSON.stringify(globalState), 86400);
    await this.redis.set(historyKey, JSON.stringify(history.slice(-30)), 86400);

    // Re-buscar cliente atualizado para collectedData
    const updatedClient = await this.prisma.client.findUnique({
      where: { id: simClient.id },
      include: { answers: { include: { question: true } } },
    });

    return {
      response: result.finalResponse,
      pipelineState: result.updatedState?.pipelineState || 'GATHERING',
      sessionId,
      collectedData: {
        name: updatedClient?.name,
        cpfCnpj: updatedClient?.cpfCnpj || null,
        email: updatedClient?.email || null,
        answers: updatedClient?.answers?.map((a) => ({
          questionId: a.questionId,
          question: (a as any).question?.text,
          answer: a.answer,
        })),
      },
      debug: {
        toolCalls: result.toolCallsMade,
      },
    };
  }

  async processAudio({
    from,
    messageId,
    rawMessage,
    pushName,
    phoneNumberId,
    instanceName,
    receivedAt,
    remoteJid,
  }: any) {
    // Resolve tenantId pelo instanceName para usar nas chamadas de envio
    let audioTenantId: string | undefined;
    if (instanceName) {
      const t = await this.prisma.tenant.findFirst({
        where: { evolutionInstanceName: instanceName },
        select: { id: true },
      });
      audioTenantId = t?.id;
    }

    try {
      await this.whatsapp.sendPresence(from, 'recording', 5000, audioTenantId);
      const instance =
        instanceName || phoneNumberId || process.env.EVOLUTION_INSTANCE;

      this.logger.log(`🎤 Baixando áudio de ${from} (messageId: ${messageId})`);

      // Evolution API v2 requer: { key, message } — apenas os campos essenciais
      // Campos extras (messageTimestamp, pushName, status, etc.) podem causar 400
      const mediaPayload = rawMessage
        ? {
            key: rawMessage.key,
            message: rawMessage.message,
          }
        : { key: { id: messageId } };

      this.logger.debug(
        `🎤 [getBase64] Payload keys: ${Object.keys(mediaPayload).join(', ')} | hasKey: ${!!mediaPayload?.key} | hasMessage: ${!!mediaPayload?.message} | keyId: ${mediaPayload?.key?.id}`,
      );

      const response = await axios.post(
        `${process.env.EVOLUTION_API_URL}/chat/getBase64FromMediaMessage/${instance}`,
        { message: mediaPayload },
        { headers: { apikey: process.env.EVOLUTION_API_KEY } },
      );

      const base64Audio = response.data?.base64;
      if (!base64Audio) {
        this.logger.warn(
          `⚠️ Áudio vazio de ${from}. Response keys: ${Object.keys(response.data || {}).join(', ')}`,
        );
        return this.whatsapp.sendText(
          from,
          'Não consegui ouvir o áudio. Pode digitar?',
          audioTenantId,
        );
      }

      this.logger.log(
        `🎤 Áudio recebido de ${from} (${Math.round(base64Audio.length / 1024)}KB). Transcrevendo...`,
      );

      const text = await this.transcribeAudio(
        Buffer.from(base64Audio, 'base64'),
      );

      if (!text) {
        this.logger.warn(`⚠️ Transcrição vazia para áudio de ${from}`);
        return this.whatsapp.sendText(
          from,
          'Não entendi. Pode repetir?',
          audioTenantId,
        );
      }

      this.logger.log(`🎤 Transcrição de ${from}: "${text}"`);

      await this.processMessage({
        from,
        text: `[Áudio transcrito]: ${text}`,
        pushName,
        phoneNumberId,
        instanceName,
        isTranscribed: true,
        receivedAt,
        messageId,
        remoteJid,
      });
    } catch (error: any) {
      this.logger.error(
        `❌ Erro ao processar áudio de ${from}: ${error.message}`,
        error.response?.data
          ? JSON.stringify(error.response.data)
          : error.stack,
      );
      this.whatsapp.sendText(from, 'Erro ao processar áudio.', audioTenantId);
    }
  }

  async sendUnsupportedMediaReply(phone: string, instanceName?: string) {
    await this.whatsapp.sendText(
      phone,
      'Desculpe, no momento consigo atender apenas por *texto* e *áudio* 🎤\n\nComo posso te ajudar? 😊',
      undefined,
      undefined,
      undefined,
      instanceName,
    );
  }

  async saveRating({
    from,
    rating,
    comment,
  }: {
    from: string;
    rating: number;
    comment?: string;
  }) {
    // Busca o cliente pelo telefone para encontrar o tenant correto
    const client = await this.prisma.client.findFirst({
      where: { phone: from },
      include: { tenant: true },
      orderBy: { updatedAt: 'desc' },
    });
    if (!client || !client.tenant?.isActive) return;

    const tenantId = client.tenantId;

    const lastAppointment = await this.prisma.appointment.findFirst({
      where: { tenantId, clientId: client.id, status: 'COMPLETED' },
      orderBy: { endAt: 'desc' },
    });
    if (!lastAppointment) return;

    // Evitar avaliação duplicada para o mesmo agendamento.
    // Se já existir sem comentário, complementa com texto do cliente.
    const existingReview = await this.prisma.review.findFirst({
      where: { appointmentId: lastAppointment.id, clientId: client.id },
    });
    if (existingReview) {
      if (comment && !existingReview.comment) {
        await this.prisma.review.update({
          where: { id: existingReview.id },
          data: { comment },
        });
      }
      await this.finalizeRatingFlow(tenantId, from);
      return;
    }

    await this.prisma.review.create({
      data: {
        tenantId,
        appointmentId: lastAppointment.id,
        clientId: client.id,
        rating,
        comment: comment || null,
      },
    });

    const aiName = client.tenant.aiName || 'Assistente';
    const messages: Record<number, string> = {
      5: `que ótimo! fico feliz que gostou 😊 até a próxima! — ${aiName}`,
      4: `obrigada pelo feedback! até a próxima 😊 — ${aiName}`,
      3: 'obrigada por avaliar. vamos melhorar sempre!',
    };

    const ratingTime = 3000;
    await this.whatsapp.sendPresence(from, 'composing', ratingTime, tenantId);
    await new Promise((resolve) => setTimeout(resolve, ratingTime));
    await this.whatsapp.sendText(
      from,
      messages[rating] ?? 'obrigada pela avaliação!',
      tenantId,
      undefined,
      undefined,
      undefined,
      { skipPersistence: true },
    );

    await this.finalizeRatingFlow(tenantId, from);
  }

  /** Marca que o cliente está aguardando avaliação (TTL 24h) */
  async markAwaitingRating(phone: string): Promise<void> {
    await this.redis.set(`rating:awaiting:${phone}`, '1', 86400);
  }

  /** Verifica se o cliente está aguardando avaliação */
  async isAwaitingRating(phone: string): Promise<boolean> {
    const val = await this.redis.get(`rating:awaiting:${phone}`);
    return val === '1';
  }

  private async finalizeRatingFlow(
    tenantId: string,
    phone: string,
  ): Promise<void> {
    await this.redis.del(`rating:awaiting:${phone}`);

    await this.prisma.conversation.updateMany({
      where: {
        tenantId,
        clientPhone: phone,
        closedAt: null,
        status: { in: ['BOT', 'OPEN'] },
      },
      data: {
        status: 'CLOSED',
        closedAt: new Date(),
        closedReason: 'Atendimento avaliado',
      },
    });

    await Promise.all(
      this.aiRuntimeKeys
        .allSessionStateKeys(tenantId, phone)
        .map((key) => this.redis.del(key)),
    );
  }

  private async transcribeAudio(audioBuffer: Buffer): Promise<string> {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const file = await toFile(audioBuffer, `audio_${randomUUID()}.ogg`, {
      type: 'audio/ogg',
    });

    const transcription = await openai.audio.transcriptions.create({
      file,
      model: 'whisper-1',
      language: 'pt',
    });

    return transcription.text?.trim() || '';
  }

  private sanitizeName(name: string): string {
    return name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\s'-]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
  }

  private resolveTrackedLlmModel(): string {
    return this.llmGateway.getActiveModelName();
  }

  private normalizeForMatch(value: string): string {
    return (value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private detectForcedHumanEscalation(text: string): {
    reason: string;
    customerMessage: string;
  } | null {
    const normalized = this.normalizeForMatch(text);
    if (!normalized) return null;

    const lostItemPatterns = [
      /\bachados?\s+e\s+perdidos?\b/,
      /\b(esqueci|perdi|deixei)\b.{0,30}\b(celular|telefone|iphone|chave|carteira|documento|rg|cpf|bolsa|oculos|oculo)\b/,
    ];

    if (lostItemPatterns.some((pattern) => pattern.test(normalized))) {
      return {
        reason:
          'Cliente relatou possível objeto pessoal esquecido no estabelecimento (achados e perdidos).',
        customerMessage:
          'Entendi. Vou avisar agora o estabelecimento para verificarem isso e um responsável falar com você. Também vou notificar o contato de fallback para agilizar o retorno. Por favor, aguarde.',
      };
    }

    const emergencyPatterns = [
      /\b(falta de ar|desmaio|desmaiei|convulsao|convulsao|sangramento|dor no peito|reacao alergica|emergencia medica|urgencia medica)\b/,
      /\b(nao consigo respirar|nao estou conseguindo respirar)\b/,
    ];

    if (emergencyPatterns.some((pattern) => pattern.test(normalized))) {
      return {
        reason:
          'Mensagem com possível situação de emergência/risco à saúde; necessário atendimento humano imediato.',
        customerMessage:
          'Sinto muito por isso. Vou acionar imediatamente o atendimento humano e notificar o responsável agora. Se houver risco imediato à saúde, procure atendimento de urgência (SAMU 192).',
      };
    }

    const legalOrSecurityPatterns = [
      /\b(processo|processar|advogado|delegacia|boletim de ocorrencia|b o|procon|policia|policia)\b/,
      /\b(assedio|agressao|violencia|abuso|ameaca)\b/,
      /\b(vazamento de dados|lgpd|dados pessoais vazaram)\b/,
    ];

    if (legalOrSecurityPatterns.some((pattern) => pattern.test(normalized))) {
      return {
        reason:
          'Mensagem sensível (jurídica/segurança/privacidade); necessário encaminhamento para responsável humano.',
        customerMessage:
          'Entendi a gravidade do seu relato. Vou encaminhar agora para o responsável humano do estabelecimento e notificar o contato de fallback para retorno prioritário.',
      };
    }

    const financialDisputePatterns = [
      /\b(estorno|chargeback|cobranca indevida|cobranca errada|fraude|cartao clonado|pix errado)\b/,
    ];

    if (financialDisputePatterns.some((pattern) => pattern.test(normalized))) {
      return {
        reason:
          'Cliente relatou disputa financeira/cobrança sensível; necessário atendimento humano.',
        customerMessage:
          'Entendi. Vou encaminhar seu caso agora para atendimento humano e notificar o responsável para tratar essa situação com prioridade.',
      };
    }

    return null;
  }

  private async detectFaqWithoutCoverageEscalation(
    tenantId: string,
    text: string,
  ): Promise<{ reason: string; customerMessage: string } | null> {
    const normalized = this.normalizeForMatch(text);
    if (!normalized) return null;
    if (!this.looksLikeFaqCoverageCandidate(normalized)) return null;

    const faqInfos = await this.prisma.tenantFaqInfo.findMany({
      where: { tenantId, isActive: true },
      select: {
        category: true,
        title: true,
        content: true,
      },
      orderBy: [{ category: 'asc' }, { order: 'asc' }],
    });

    if (faqInfos.length === 0) {
      return {
        reason:
          'Pergunta classificada como FAQ sem nenhuma cobertura ativa em tenant_faq_infos.',
        customerMessage:
          'Não encontrei essa informação cadastrada com segurança no momento. Vou acionar um responsável humano agora e notificar o contato de fallback para agilizar seu retorno.',
      };
    }

    const categoryHint = this.detectFaqCategoryHint(normalized);
    if (categoryHint) {
      const hasCategoryCoverage = faqInfos.some(
        (info) => info.category === categoryHint,
      );
      if (!hasCategoryCoverage) {
        return {
          reason: `Pergunta classificada como FAQ sem cobertura ativa da categoria ${categoryHint} em tenant_faq_infos.`,
          customerMessage:
            'Entendi sua dúvida e, para te responder com precisão, preciso acionar um responsável humano agora. Já notifiquei o contato de fallback para priorizar seu retorno.',
        };
      }
      return null;
    }

    const hasKeywordCoverage = this.hasTenantFaqKeywordCoverage(
      normalized,
      faqInfos,
    );
    if (hasKeywordCoverage) {
      return null;
    }

    return {
      reason:
        'Pergunta de FAQ sem correspondência textual com conteúdos ativos em tenant_faq_infos.',
      customerMessage:
        'Quero te responder com segurança, mas essa informação não está claramente cadastrada aqui. Vou transferir para um responsável humano agora e notificar o fallback para acelerar o retorno.',
    };
  }

  private looksLikeFaqCoverageCandidate(normalizedText: string): boolean {
    const topicPattern =
      /\b(pix|cartao|credito|debito|dinheiro|boleto|parcel|pagamento|convenio|convenios|plano|seguro|desconto|promocao|cupom|fidelidade|como funciona|metodo|atendimento domiciliar|atendimento online|presencial|retorno|documentos|endereco|onde fica|localizacao|estacionamento|horario de funcionamento|abre|fecha|whatsapp|telefone)\b/;

    const bookingFlowPattern =
      /\b(agendar|marcar|remarcar|reagendar|desmarcar|cancelar agendamento|vaga|vagas|horario para|horario pra|disponivel|disponibilidade)\b/;

    return (
      topicPattern.test(normalizedText) &&
      !bookingFlowPattern.test(normalizedText)
    );
  }

  private detectFaqCategoryHint(normalizedText: string): string | null {
    if (/\b(convenio|convenios|plano|seguro)\b/.test(normalizedText)) {
      return 'INSURANCE';
    }

    if (/\b(desconto|promocao|cupom|fidelidade)\b/.test(normalizedText)) {
      return 'DISCOUNTS';
    }

    if (
      /\b(pix|cartao|credito|debito|dinheiro|boleto|parcel|pagamento)\b/.test(
        normalizedText,
      )
    ) {
      return 'PAYMENT_METHODS';
    }

    if (
      /\b(como funciona|metodo|atendimento domiciliar|atendimento online|presencial|retorno|documentos|protocolo|avaliacao)\b/.test(
        normalizedText,
      )
    ) {
      return 'WORK_METHOD';
    }

    if (
      /\b(endereco|onde fica|localizacao|estacionamento|horario de funcionamento|abre|fecha|telefone|whatsapp)\b/.test(
        normalizedText,
      )
    ) {
      return 'GENERAL';
    }

    return null;
  }

  private hasTenantFaqKeywordCoverage(
    normalizedText: string,
    faqInfos: Array<{ category: string; title: string; content: string }>,
  ): boolean {
    const tokens = this.extractMeaningfulFaqTokens(normalizedText);
    if (tokens.length === 0) return faqInfos.length > 0;

    return faqInfos.some((info) => {
      const normalizedFaq = this.normalizeForMatch(
        `${info.title} ${info.content}`,
      );
      return tokens.some((token) => normalizedFaq.includes(token));
    });
  }

  private extractMeaningfulFaqTokens(normalizedText: string): string[] {
    const stopWords = new Set([
      'a',
      'o',
      'as',
      'os',
      'de',
      'do',
      'da',
      'dos',
      'das',
      'e',
      'ou',
      'que',
      'qual',
      'quais',
      'como',
      'com',
      'para',
      'por',
      'sem',
      'tem',
      'têm',
      'temos',
      'aceita',
      'aceitam',
      'voces',
      'vocês',
      'me',
      'minha',
      'meu',
      'eu',
      'ai',
      'sao',
      'são',
      'podem',
      'pode',
      'queria',
      'gostaria',
      'saber',
      'sobre',
      'mais',
    ]);

    const rawTokens = normalizedText
      .split(' ')
      .map((token) => token.trim())
      .filter((token) => token.length >= 3 && !stopWords.has(token));

    return Array.from(new Set(rawTokens));
  }

  private async escalateToHumanAndReply(params: {
    tenantId: string;
    from: string;
    conversationId: string;
    reason: string;
    customerMessage: string;
    resolvedInstanceName?: string;
  }): Promise<void> {
    const {
      tenantId,
      from,
      conversationId,
      reason,
      customerMessage,
      resolvedInstanceName,
    } = params;

    await this.toolExecutor.execute(tenantId, from, 'request_human', {
      reason,
    });

    const escalationBotMessage = await this.prisma.message.create({
      data: {
        conversationId,
        direction: 'OUTBOUND',
        content: customerMessage,
        isFromBot: true,
        sentAt: new Date(),
      },
    });

    this.pusherService.emitToTenant(tenantId, 'new_message', {
      conversationId,
      message: escalationBotMessage,
    });

    await this.whatsapp.sendText(
      from,
      customerMessage,
      tenantId,
      conversationId,
      undefined,
      resolvedInstanceName,
      { skipPersistence: true },
    );
  }

  private async sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private calculateTypingDelay(text: string): number {
    const base = 800;
    const charDelay = text.length * 20;
    const randomDelay = Math.floor(Math.random() * 1000);
    return Math.min(Math.max(base + charDelay + randomDelay, 800), 4500);
  }

  private async persistInboundMessage(
    tenantId: string,
    clientPhone: string,
    inbound: string,
    isTranscribed = false,
    receivedAt?: Date,
    clientName?: string,
  ) {
    const existing = await this.prisma.conversation.findUnique({
      where: { tenantId_clientPhone: { tenantId, clientPhone } },
    });
    const conv = await this.prisma.conversation.upsert({
      where: { tenantId_clientPhone: { tenantId, clientPhone } },
      create: {
        tenantId,
        clientName,
        clientPhone,
        status: 'HUMAN',
        lastMessageAt: brDayjs().toDate(),
      },
      update: { lastMessageAt: brDayjs().toDate() },
    });
    if (!existing)
      this.pusherService.emitToTenant(tenantId, 'new_conversation', conv);
    const message = await this.prisma.message.create({
      data: {
        conversationId: conv.id,
        direction: 'INBOUND',
        content: inbound,
        isFromBot: false,
        isTranscribed,
        sentAt: receivedAt ?? brDayjs().toDate(),
      },
    });
    this.pusherService.emitToTenant(tenantId, 'new_message', {
      conversationId: conv.id,
      message,
    });
  }
}
