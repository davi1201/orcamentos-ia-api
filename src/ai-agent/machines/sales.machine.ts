// src/ai-agent/machines/sales.machine.ts
import { Injectable, Logger } from '@nestjs/common';
import {
  IAgentMachine,
  IntentType,
  LlmUsageAccumulator,
  MachineContext,
  MachineResponse,
} from './machine.interface';
import { LlmProvider, LlmMessage } from '../llm/index';
import { LlmGatewayService } from '../llm/llm-gateway.service';
import { AiToolExecutorService } from '../ai-tool-executor.service';
import { PipelineManagerService } from '../pipeline-manager.service';
import { AiPromptBuilderService } from '../ai-prompt-builder.service';
import { BusinessProfileResolver } from '../profiles/business-profile.resolver';
import {
  buildContextWindow,
  writeDebugPrompt,
  compressOldToolResults,
} from '../utils/context-window.util';
import { AiDebugService } from '../utils/ai-debug.service';

import { PipelineState } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { WhatsappService } from '../../whatsapp/whatsapp.service';
import {
  MessageIntentExtractorService,
  ExtractedIntent,
} from '../extractors/message-intent-extractor.service';
import { getSalesStageToolNames } from '../contracts/sales-stage-tools.contract';

@Injectable()
export class SalesMachineService implements IAgentMachine {
  private readonly logger = new Logger(SalesMachineService.name);
  readonly intent = IntentType.NEW_SALES;
  private llm: LlmProvider;

  constructor(
    private llmGateway: LlmGatewayService,
    private toolExecutor: AiToolExecutorService,
    private pipelineManager: PipelineManagerService,
    private promptBuilder: AiPromptBuilderService,
    private profileResolver: BusinessProfileResolver,
    private prisma: PrismaService,
    private whatsapp: WhatsappService,
    private aiDebug: AiDebugService,
    private intentExtractor: MessageIntentExtractorService,
  ) {
    this.llm = llmGateway;
  }
  private async countActiveProfessionals(
    tenantId: string,
    serviceIds?: string[],
  ): Promise<number> {
    if (!serviceIds || serviceIds.length === 0) return 1;

    const professionals = await this.findBookableProfessionals(
      tenantId,
      serviceIds,
    );
    return professionals.length;
  }

  private async getActiveProfessionals(
    tenantId: string,
    serviceIds?: string[],
  ): Promise<
    {
      id: string;
      name: string;
      sex?: string | null;
      description?: string | null;
    }[]
  > {
    if (!serviceIds || serviceIds.length === 0) return [];

    const professionals = await this.findBookableProfessionals(
      tenantId,
      serviceIds,
    );
    return professionals.map((prof) => ({
      id: prof.id,
      name: prof.name,
      sex: prof.sex,
      description: prof.description,
    }));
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

  private async findBookableProfessionals(
    tenantId: string,
    serviceIds: string[],
  ) {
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
              id: { in: serviceIds },
            },
          },
        },
      },
      select: {
        id: true,
        name: true,
        sex: true,
        description: true,
        businessHours: { select: { isOpen: true } },
      },
    });

    return professionals.filter((prof) =>
      this.hasEffectiveOpenHours(prof, hasGlobalOpenHours),
    );
  }

  async process(context: MachineContext): Promise<MachineResponse> {
    const {
      tenantId,
      clientPhone,
      clientData,
      tenantConfig,
      history,
      state,
      isSimulation,
    } = context;

    // Blindagem contra cache limpo do Redis
    let currentState = state;
    if (
      !currentState ||
      Object.keys(currentState).length === 0 ||
      !currentState.pipelineState
    ) {
      currentState = {
        pipelineState: 'GATHERING',
        step: 'INITIAL',
        greeted: false,
      };
    }

    // Reset para nova conversa após agendamento concluído
    if (currentState.hasConfirmedSummary) {
      currentState = {
        pipelineState: currentState.pipelineState,
        step: 'INITIAL',
        greeted: false,
      };
    }

    let currentClient = clientData;
    const profile = this.profileResolver.resolve(tenantConfig);

    // ── PRÉ-EXTRAÇÃO DE INTENÇÃO (antes do LLM) ──
    // Analisar a última mensagem do cliente para identificar serviço, profissional, data e período
    const lastUserMsg = [...history].reverse().find((m) => m.role === 'user');
    let extractedIntent: ExtractedIntent = {};

    if (lastUserMsg?.content && !currentState.hasConfirmedSummary) {
      try {
        extractedIntent = await this.intentExtractor.extract(
          lastUserMsg.content,
          tenantId,
          currentState.selectedServiceIds,
        );

        // Auto-selecionar serviço se confidence ≥ 0.85 e nenhum selecionado ainda
        if (
          extractedIntent.service &&
          extractedIntent.service.confidence >= 0.85 &&
          !currentState.selectedServiceIds?.length
        ) {
          // Validar que o serviço existe no banco
          const validService = await this.prisma.service.findFirst({
            where: {
              id: extractedIntent.service.id,
              tenantId,
              isActive: true,
              deletedAt: null,
            },
            select: { id: true, name: true, isEntryLevel: true },
          });
          if (validService) {
            currentState.selectedServiceIds = [validService.id];
            // Quando o serviço é AUTO-selecionado (pré-extração), NÃO forçar
            // verificação de pacotes. Pacotes serão verificados apenas quando:
            // 1. O AI chamar select_services deliberadamente (fluxo natural)
            // 2. O cliente perguntar sobre pacotes
            // Isso evita o bug de pacotes oferecidos sem solicitação.
            currentState.packageChecked = true;
            currentState.packageCheckPending = false;
            this.logger.log(
              `[SalesMachine] Auto-selected service: ${validService.name} (confidence: ${(extractedIntent.service.confidence * 100).toFixed(0)}%)`,
            );
          }
        }

        // Auto-selecionar profissional se confidence ≥ 0.85 e nenhum selecionado
        if (
          extractedIntent.professional &&
          extractedIntent.professional.confidence >= 0.85 &&
          !currentState.selectedProfessionalId
        ) {
          currentState.selectedProfessionalId = extractedIntent.professional.id;
          this.logger.log(
            `[SalesMachine] Auto-selected professional: ${extractedIntent.professional.name} (confidence: ${(extractedIntent.professional.confidence * 100).toFixed(0)}%)`,
          );
        }

        // Auto-setar data se encontrada e nenhuma selecionada
        // SKIP quando GATHERING e birthDate pendente — datas como 12/01/1992 são nascimento, não agendamento
        const isBirthDatePending =
          tenantConfig.aiConfig?.collectBirthDate &&
          !currentClient?.birthDate &&
          currentState.pipelineState === 'GATHERING';
        if (extractedIntent.date && !isBirthDatePending) {
          if (currentState.selectedDate !== extractedIntent.date) {
            currentState.selectedDate = extractedIntent.date;
            this.logger.log(
              `[SalesMachine] Auto-selected date: ${extractedIntent.date}`,
            );
          }
        }

        // Auto-setar período se encontrado
        if (extractedIntent.period) {
          currentState.selectedPeriod = extractedIntent.period;
        }

        // Auto-setar horário específico se encontrado
        // Sempre atualizar — o cliente pode mudar de ideia (ex: "17h" → "09h")
        if (extractedIntent.time) {
          if (currentState.selectedTime !== extractedIntent.time) {
            currentState.selectedTime = extractedIntent.time;
            this.logger.log(
              `[SalesMachine] Auto-selected time: ${extractedIntent.time}`,
            );
          }
        }

        // Se o serviço mencionado não for confiável, validar ANTES de seguir com coleta.
        // Isso evita só descobrir no final que o serviço não existe no catálogo.
        if (
          extractedIntent.serviceNeedsValidation &&
          !currentState.selectedServiceIds?.length
        ) {
          const searchTerm =
            extractedIntent.serviceMention || extractedIntent.service?.name;
          if (searchTerm) {
            this.logger.debug(
              `[SalesMachine] Early service validation: "${searchTerm}"`,
            );

            const listResultRaw = await this.toolExecutor.execute(
              tenantId,
              clientPhone,
              'list_services',
              {
                searchTerm,
                phone: clientPhone,
                state: currentState,
                isSimulation: !!isSimulation,
              },
            );

            let parsedListResult: any = [];
            try {
              parsedListResult = JSON.parse(listResultRaw);
            } catch {
              parsedListResult = [];
            }

            const foundServices =
              this.extractServicesFromListResult(parsedListResult);

            if (foundServices.length === 0) {
              currentState.extractedIntent = extractedIntent;
              return {
                finalResponse:
                  `No momento não encontrei o serviço *${searchTerm}* no nosso catálogo. ` +
                  'Se você quiser, eu te mostro os serviços disponíveis para agendarmos agora.',
                updatedState: currentState,
                toolCallsMade: ['list_services'],
                usage: {
                  promptTokens: 0,
                  completionTokens: 0,
                  cacheWriteTokens: 0,
                  cacheReadTokens: 0,
                  totalTokens: 0,
                  llmCalls: 0,
                },
              };
            }
          }
        }
      } catch (err: any) {
        this.logger.warn(
          `[SalesMachine] Intent extraction failed: ${err.message}`,
        );
      }
    }

    // Salvar extração no state para o prompt builder usar
    currentState.extractedIntent = extractedIntent;

    currentState.pipelineState = this.pipelineManager.evaluate(
      tenantConfig.aiConfig,
      currentClient,
      currentState,
      currentState.pipelineState,
      tenantConfig,
      profile,
    );

    // Segurar transição para BOOKING se pacotes ainda não foram verificados
    if (
      currentState.pipelineState === 'BOOKING' &&
      (currentState.packageCheckPending ||
        (currentState.packagesFound && !currentState.packageOffered))
    ) {
      currentState.pipelineState = PipelineState.PRESENTING;
      this.logger.debug(
        '[SalesMachine] Holding initial BOOKING: packages not yet checked/offered',
      );
    }

    // Sinalizar que a intro do qualifying já passou (para o prompt não gerar intro genérica)
    if (
      currentState.pipelineState === 'QUALIFYING' &&
      !currentState.qualifyingIntroSent
    ) {
      currentState.qualifyingIntroSent = true;
    }

    const initialProfCount = await this.countActiveProfessionals(
      tenantId,
      currentState.selectedServiceIds,
    );

    const availableProfessionals = await this.getActiveProfessionals(
      tenantId,
      currentState.selectedServiceIds,
    );

    const systemPrompt = await this.promptBuilder.buildSystemPrompt(
      tenantId,
      clientPhone,
      currentState,
      currentClient,
      currentState.pipelineState,
      initialProfCount,
      availableProfessionals,
    );

    const contextHistory = buildContextWindow(history);

    const aiMessages: LlmMessage[] = [
      { role: 'system', content: systemPrompt },
      ...contextHistory,
    ];

    const nameAlreadySaved =
      !!currentClient?.name && this.pipelineManager.hasValidName(currentClient);
    const hasSpecificServiceIntent =
      !!extractedIntent?.service || !!extractedIntent?.serviceMention;
    let availableTools = this.getAvailableTools(
      currentState.pipelineState,
      tenantConfig.aiConfig,
      nameAlreadySaved,
      tenantId,
    );

    this.logger.debug(
      `[SalesMachine] Stage: ${currentState.pipelineState} | Tools: ${availableTools.map((t) => t.function.name).join(', ')}`,
    );

    let finalResponse = '';
    let aiRounds = 0;
    let roundStartIdx = aiMessages.length; // track onde começa cada round
    const toolCallsMade: string[] = [];
    const toolCallCache = new Map<string, string>();
    let toolFailures = 0;
    const accumulatedTextParts: string[] = []; // Acumular texto de rounds intermediários (text+tool_calls)
    let listServicesForced = false; // Evitar loop infinito ao forçar listagem do catálogo
    let emptyResponseRetried = false; // Evitar loop infinito ao re-tentar resposta vazia
    let hallucinationRetried = false; // Evitar loop infinito nos guards anti-alucinação
    let packageCheckForced = false; // Evitar loop infinito ao forçar list_service_packages
    const usageAcc: LlmUsageAccumulator = {
      promptTokens: 0,
      completionTokens: 0,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      totalTokens: 0,
      llmCalls: 0,
    };

    // ── INITIAL HINT: Se o serviço foi auto-selecionado e pacotes precisam ser verificados,
    // instruir a IA ANTES do primeiro round. Só quando já estamos em PRESENTING (fluxo natural).
    if (
      currentState.packageCheckPending &&
      currentState.pipelineState === 'PRESENTING' &&
      currentState.selectedServiceIds?.length
    ) {
      aiMessages.push({
        role: 'system',
        content:
          '[SYSTEM] O serviço já foi selecionado automaticamente. Chame list_service_packages para verificar se há pacotes disponíveis. Se houver, mencione brevemente ao cliente sem pressionar. Depois prossiga para o agendamento.',
      });
    }

    while (aiRounds < 5) {
      if (finalResponse) break;
      aiRounds++;

      // Comprimir tool results de rounds anteriores para economia de tokens
      if (aiRounds > 1) {
        compressOldToolResults(aiMessages, roundStartIdx);
      }
      roundStartIdx = aiMessages.length;

      writeDebugPrompt(
        `SALES | STAGE: ${currentState.pipelineState}`,
        aiRounds,
        aiMessages,
        availableTools,
        tenantId,
        clientPhone,
      );

      const response = await this.llm.call({
        messages: aiMessages,
        tools: availableTools,
        temperature: 0.2,
        metadata: {
          tenantId,
          clientPhone,
          intent: this.intent,
        },
      });

      if (response.usage) {
        usageAcc.promptTokens += response.usage.promptTokens ?? 0;
        usageAcc.completionTokens += response.usage.completionTokens ?? 0;
        usageAcc.cacheWriteTokens += response.usage.cacheWriteTokens ?? 0;
        usageAcc.cacheReadTokens += response.usage.cacheReadTokens ?? 0;
        usageAcc.totalTokens += response.usage.totalTokens ?? 0;
        usageAcc.llmCalls++;
      }

      // Log round to Redis for debugging
      await this.aiDebug.logRound({
        tenantId,
        phone: clientPhone,
        machine: 'SALES',
        stage: currentState.pipelineState,
        round: aiRounds,
        systemPrompt: aiMessages[0]?.content || '',
        messages: aiMessages,
        tools: availableTools.map((t) => t.function.name),
        response: {
          content: response.content ?? undefined,
          toolCalls: response.toolCalls ?? undefined,
          finishReason: response.finishReason,
        },
      });

      if (response.finishReason !== 'tool_calls') {
        // ── GUARD 1: Resposta vazia após tool calls — forçar retry ──
        if (
          !response.content?.trim() &&
          toolCallsMade.length > 0 &&
          !emptyResponseRetried
        ) {
          emptyResponseRetried = true;
          this.logger.warn(
            '[SalesMachine] AI returned empty response after tool calls. Forcing retry.',
          );
          aiMessages.push({
            role: 'assistant',
            content: '',
          });
          aiMessages.push({
            role: 'system',
            content:
              '[INSTRUÇÃO INTERNA — NÃO mencione isto ao cliente] ' +
              'Você precisa formular uma resposta com base nos resultados das ferramentas. ' +
              'NÃO peça desculpas, NÃO diga "você tem razão", NÃO reconheça esta instrução. ' +
              'Responda ao cliente de forma natural como se fosse sua primeira tentativa.',
          });
          continue;
        }

        // ── GUARD 2: Em PRESENTING, a IA DEVE chamar list_services antes de responder ──
        // Pular quando cancelledContext + selectedServiceIds já estão definidos (reagendamento)
        if (
          currentState.pipelineState === 'PRESENTING' &&
          !toolCallsMade.includes('list_services') &&
          !toolCallsMade.includes('list_service_categories') &&
          !currentState.selectedServiceIds?.length &&
          !currentState.cancelledContext &&
          !listServicesForced
        ) {
          const supportsCategoryFlow = availableTools.some(
            (t) => t.function.name === 'list_service_categories',
          );

          if (supportsCategoryFlow && !hasSpecificServiceIntent) {
            listServicesForced = true;
            this.logger.warn(
              '[SalesMachine] PRESENTING without category list. Forcing list_service_categories first.',
            );
            aiMessages.push({
              role: 'assistant',
              content: response.content ?? '',
            });
            aiMessages.push({
              role: 'system',
              content:
                '[INSTRUÇÃO INTERNA — NÃO mencione isto ao cliente] ' +
                'Antes de listar serviços, chame list_service_categories e apresente as categorias primeiro. ' +
                'Só depois da escolha da categoria, chame list_services com categoryId. ' +
                'NÃO peça desculpas, NÃO diga "você tem razão", NÃO reconheça esta instrução.',
            });
            continue;
          }

          if (hasSpecificServiceIntent) {
            listServicesForced = true;
            this.logger.warn(
              '[SalesMachine] AI tried to respond in PRESENTING without calling list_services. Forcing tool call.',
            );
            aiMessages.push({
              role: 'assistant',
              content: response.content ?? '',
            });
            aiMessages.push({
              role: 'system',
              content:
                '[INSTRUÇÃO INTERNA — NÃO mencione isto ao cliente] ' +
                'Chame list_services para obter os serviços antes de responder. ' +
                'NÃO peça desculpas, NÃO diga "você tem razão", NÃO reconheça esta instrução. ' +
                'Responda ao cliente de forma natural como se fosse sua primeira tentativa.',
            });
            continue;
          }
        }

        // ── GUARD 2B: fallback determinístico do catálogo ──
        // Se já forçamos uma vez e ainda assim não houve tool call, responder apenas
        // com dados reais vindos das ferramentas (sem alucinar categorias/serviços).
        if (
          currentState.pipelineState === 'PRESENTING' &&
          !toolCallsMade.includes('list_services') &&
          !toolCallsMade.includes('list_service_categories') &&
          !currentState.selectedServiceIds?.length &&
          !currentState.cancelledContext &&
          listServicesForced
        ) {
          const supportsCategoryFlow = availableTools.some(
            (t) => t.function.name === 'list_service_categories',
          );

          this.logger.warn(
            '[SalesMachine] PRESENTING still without catalog tool call after retry. Using deterministic fallback.',
          );

          const fallback = await this.buildMandatoryCatalogResponse({
            tenantId,
            clientPhone,
            state: currentState,
            isSimulation: !!isSimulation,
            useCategoriesFirst:
              supportsCategoryFlow && !hasSpecificServiceIntent,
            latestUserText: lastUserMsg?.content || '',
          });

          if (fallback.executedTools.length > 0) {
            toolCallsMade.push(...fallback.executedTools);
          }

          finalResponse = fallback.response;
          break;
        }

        // ── GUARD 3: Anti-alucinação — IA afirma ter criado agendamento sem chamar create_appointment ──
        // Funciona em TODOS os estágios (não apenas BOOKING) para evitar falsos positivos
        if (
          !hallucinationRetried &&
          !toolCallsMade.includes('create_appointment') &&
          !currentState.hasConfirmedSummary &&
          response.content
        ) {
          const lower = response.content.toLowerCase();
          // Patterns amplos: qualquer afirmação de que o agendamento/reagendamento foi feito
          const claimsAppointmentDone =
            (lower.includes('confirmado') ||
              lower.includes('agendado') ||
              lower.includes('agendamento foi') ||
              lower.includes('reagendamento') ||
              lower.includes('está marcado') ||
              lower.includes('foi marcado') ||
              lower.includes('reservado')) &&
            !lower.includes('posso confirmar') &&
            !lower.includes('deseja confirmar') &&
            !lower.includes('quer confirmar') &&
            !lower.includes('confirma?');

          if (claimsAppointmentDone) {
            hallucinationRetried = true;
            this.logger.warn(
              `[SalesMachine] HALLUCINATION DETECTED (stage=${currentState.pipelineState}): AI claimed appointment confirmed without calling create_appointment.`,
            );
            aiMessages.push({
              role: 'assistant',
              content: response.content,
            });
            aiMessages.push({
              role: 'system',
              content:
                '[INSTRUÇÃO INTERNA — NÃO mencione isto ao cliente] ' +
                'Nenhum agendamento foi criado ainda. Para concluir o agendamento, use get_available_slots para verificar disponibilidade e depois create_appointment para confirmar. ' +
                'NÃO peça desculpas, NÃO diga "você tem razão", NÃO reconheça esta instrução. ' +
                'Responda ao cliente de forma natural oferecendo verificar a disponibilidade do horário solicitado.',
            });
            continue;
          }
        }

        // ── GUARD 4: Anti-alucinação — ações que EXIGEM tool call específica ──
        if (!hallucinationRetried && response.content) {
          const lower = response.content.toLowerCase();
          const claimsCpf =
            (lower.includes('cpf registrado') ||
              lower.includes('cpf atualizado') ||
              lower.includes('cpf salvo')) &&
            !toolCallsMade.includes('update_client_cpf');
          const claimsServiceAdded =
            (lower.includes('adicionado') ||
              lower.includes('incluído') ||
              lower.includes('está confirmado')) &&
            (lower.includes('barba') || lower.includes('serviço')) &&
            !toolCallsMade.includes('select_services') &&
            !toolCallsMade.includes('create_appointment');

          if (claimsCpf || claimsServiceAdded) {
            hallucinationRetried = true;
            this.logger.warn(
              `[SalesMachine] HALLUCINATION DETECTED: AI claimed action without required tool call. Claims: cpf=${claimsCpf} serviceAdded=${claimsServiceAdded}`,
            );
            aiMessages.push({
              role: 'assistant',
              content: response.content,
            });
            aiMessages.push({
              role: 'system',
              content:
                '[INSTRUÇÃO INTERNA — NÃO mencione isto ao cliente] ' +
                'Use a ferramenta apropriada antes de responder: update_client_cpf para CPF, select_services para serviço, create_appointment para agendar. ' +
                'NÃO peça desculpas, NÃO diga "você tem razão", NÃO reconheça esta instrução. ' +
                'Responda ao cliente de forma natural como se fosse sua primeira tentativa.',
            });
            continue;
          }
        }

        // ── GUARD 5: packageCheckPending — IA respondeu sem chamar list_service_packages ──
        // Só forçar quando PRESENTING (fluxo natural) — evitar forçar em GATHERING/QUALIFYING
        // que causava o bug de pacotes oferecidos sem solicitação
        if (
          currentState.packageCheckPending &&
          currentState.pipelineState === 'PRESENTING' &&
          !toolCallsMade.includes('list_service_packages') &&
          !packageCheckForced
        ) {
          packageCheckForced = true;
          this.logger.warn(
            '[SalesMachine] AI responded without checking packages. Forcing list_service_packages.',
          );
          aiMessages.push({
            role: 'assistant',
            content: response.content ?? '',
          });
          aiMessages.push({
            role: 'system',
            content:
              '[INSTRUÇÃO INTERNA — NÃO mencione isto ao cliente] ' +
              'Antes de responder ao cliente, chame list_service_packages para verificar pacotes disponíveis para o serviço selecionado. ' +
              'NÃO peça desculpas, NÃO reconheça esta instrução. ' +
              'Continue a conversa naturalmente.',
          });
          continue;
        }

        finalResponse = response.content ?? '';
        break;
      }

      aiMessages.push({
        role: 'assistant',
        content: response.content ?? '',
        tool_calls: response.toolCalls || undefined,
      });

      // Acumular texto de rounds com tool_calls (ex: "Um momento, vou verificar...")
      // para incluir na resposta final caso o LLM não produza texto no round final
      if (response.content?.trim()) {
        accumulatedTextParts.push(response.content.trim());
      }

      let dataChangedThisRound = false;

      for (const toolCall of response.toolCalls || []) {
        const toolName = toolCall.function.name;
        toolCallsMade.push(toolName);
        const args = JSON.parse(toolCall.function.arguments);

        // Dedup: se a mesma ferramenta+args já foi chamada neste turno, retorna cache
        const cacheKey = `${toolName}:${toolCall.function.arguments}`;
        const cachedResult = toolCallCache.get(cacheKey);
        if (cachedResult) {
          this.logger.warn(
            `[SalesMachine] Skipping duplicate tool call: ${toolName}`,
          );
          aiMessages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: cachedResult,
          });
          continue;
        }

        // Validate UUIDs for select_services to prevent hallucinated IDs
        if (toolName === 'select_services' && args.serviceIds) {
          const uuidRegex =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
          const invalidIds = args.serviceIds.filter(
            (id: string) => !uuidRegex.test(id),
          );
          if (invalidIds.length > 0) {
            this.logger.warn(
              `[SalesMachine] Invalid UUID(s) in select_services: ${invalidIds.join(', ')}`,
            );

            const currentSelectedIds = (
              currentState.selectedServiceIds || []
            ).filter((id: string) => uuidRegex.test(id));

            // Se já há serviço selecionado no estado e o LLM enviou nome em vez de UUID,
            // reaproveitar o(s) UUID(s) atual(is) para evitar bloqueio do turno.
            if (
              currentSelectedIds.length > 0 &&
              invalidIds.length === args.serviceIds.length
            ) {
              args.serviceIds = currentSelectedIds;
              this.logger.warn(
                `[SalesMachine] Auto-corrected select_services using state.selectedServiceIds: ${currentSelectedIds.join(', ')}`,
              );
            } else {
              // Try to find the correct IDs from list_services results in history
              const listServicesResult = aiMessages.find(
                (m) =>
                  m.role === 'tool' &&
                  m.content?.includes('serviceId') &&
                  m.content?.includes('name'),
              );
              let correctionHint = '';
              if (listServicesResult?.content) {
                try {
                  const services = JSON.parse(listServicesResult.content);
                  if (Array.isArray(services) && services.length > 0) {
                    const idMap = services
                      .map((s: any) => `${s.name}: ${s.serviceId || s.id}`)
                      .join(', ');
                    correctionHint = ` Use os IDs corretos: ${idMap}`;
                  }
                } catch {
                  // ignore parse errors
                }
              }
              const errorResult = JSON.stringify({
                error: `serviceIds inválidos: ${invalidIds.join(', ')}.${correctionHint || ' Chame list_services para obter os IDs corretos.'}`,
              });
              toolCallCache.set(cacheKey, errorResult);
              aiMessages.push({
                role: 'tool',
                tool_call_id: toolCall.id,
                content: errorResult,
              });
              continue;
            }
          }
        }

        const result = await this.toolExecutor.execute(
          tenantId,
          clientPhone,
          toolName,
          {
            ...args,
            phone: clientPhone,
            state: currentState,
            isSimulation: !!isSimulation,
          },
        );

        toolCallCache.set(cacheKey, result);

        // Track failures for escalation
        const parsedResult = (() => {
          try {
            return JSON.parse(result);
          } catch {
            return null;
          }
        })();
        if (parsedResult?.error) toolFailures++;

        // Se a ferramenta retornar uma userMessage (ex: erro em create_appointment),
        // usá-la diretamente como resposta final sem passar pelo LLM.
        if (parsedResult?.userMessage) {
          finalResponse = parsedResult.userMessage;
          aiMessages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: result,
          });
          break;
        }

        const toolResult = JSON.parse(result);
        const isSuccess = !toolResult.error;
        let postToolSystemNote: string | null = null;

        // Auto-correction: when select_services returns INVALID_SERVICE_IDS with availableServices,
        // inject a system message with the correct IDs to avoid re-listing
        if (
          toolName === 'select_services' &&
          !isSuccess &&
          toolResult.error === 'INVALID_SERVICE_IDS' &&
          toolResult.availableServices?.length
        ) {
          const idList = toolResult.availableServices
            .map((s: any) => `"${s.name}": ${s.id}`)
            .join(', ');
          aiMessages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: result,
          });
          aiMessages.push({
            role: 'system',
            content: `[CORREÇÃO] IDs corretos dos serviços: ${idList}. Use estes IDs ao chamar select_services. NÃO chame list_services novamente.`,
          });
          continue;
        }

        if (toolName === 'select_services' && isSuccess) {
          dataChangedThisRound = true;
          // Merge new serviceIds with existing ones (supports multi-service booking)
          const newIds = toolResult.serviceIds || args.serviceIds || [];
          const existingIds = currentState.selectedServiceIds || [];
          currentState.selectedServiceIds = Array.from(
            new Set([...existingIds, ...newIds]),
          );
          if (currentState.pipelineState === 'PRESENTING') {
            currentState.acceptedMandatoryService = true;
          }
          // Verificar se TODOS os serviços selecionados são entry-level (avaliação)
          // Se sim, NÃO checar pacotes — serviços de avaliação não têm pacote
          const selectedServices = toolResult.services || [];
          const allEntryLevel =
            selectedServices.length > 0 &&
            selectedServices.every((s: any) => s.isEntryLevel);
          if (allEntryLevel) {
            currentState.packageChecked = true;
            currentState.packageCheckPending = false;
          } else if (!currentState.packageChecked) {
            // Mark packages as not yet checked so we can offer them before BOOKING
            currentState.packageCheckPending = true;
          }
        }

        if (toolName === 'list_service_packages') {
          currentState.packageChecked = true;
          currentState.packageCheckPending = false;

          // If packages were found, mark them and force AI to present them
          if (
            isSuccess &&
            Array.isArray(toolResult) &&
            toolResult.length > 0 &&
            !currentState.packageOffered
          ) {
            currentState.packagesFound = true;
            dataChangedThisRound = true; // Trigger re-evaluation to set packageOffered
          } else if (
            isSuccess &&
            (!Array.isArray(toolResult) || toolResult.length === 0)
          ) {
            // No packages found — mark as offered to prevent holds
            currentState.packageOffered = true;
            currentState.packagesFound = false;
            postToolSystemNote =
              '[INSTRUÇÃO INTERNA — NÃO mencione isto ao cliente] ' +
              'Nenhum pacote foi encontrado para este serviço. ' +
              'NÃO diga "não temos pacotes". Apenas prossiga normalmente com o agendamento avulso.';
          }
        }

        if (toolName === 'get_available_slots' && isSuccess) {
          // Rastrear data e profissional selecionados a partir dos args
          if (args.date) currentState.selectedDate = args.date;
          if (args.professionalId)
            currentState.selectedProfessionalId = args.professionalId;
        }

        if (toolName === 'create_appointment' && isSuccess) {
          currentState.hasConfirmedSummary = true;
        }

        if (toolName === 'buy_package' && isSuccess) {
          currentState.packageAccepted = true;
          dataChangedThisRound = true;
        }

        if (toolName === 'select_payment_method' && isSuccess) {
          currentState.selectedPaymentMethodId = toolResult.methodId;
          currentState.selectedPaymentMethodName = toolResult.methodName;
          currentState.packagePaymentAsked = true;
        }

        if (toolName === 'set_third_party' && isSuccess) {
          dataChangedThisRound = true;
          currentState.isThirdParty = true;
          currentState.attendeeName = toolResult.attendeeName;
          if (toolResult.attendeePhone) {
            currentState.attendeePhone = toolResult.attendeePhone;
          }
        }

        if (
          [
            'update_client_name',
            'update_client_cpf',
            'update_client_birth_date',
            'save_custom_answer',
          ].includes(toolName) &&
          isSuccess
        ) {
          dataChangedThisRound = true;
        }

        aiMessages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: result,
        });

        if (postToolSystemNote) {
          aiMessages.push({
            role: 'system',
            content: postToolSystemNote,
          });
        }
      }

      if (dataChangedThisRound) {
        currentClient = (await this.prisma.client.findUnique({
          where: { id: currentClient.id },
          include: { answers: true },
        })) as any;

        const newEvaluatedStage = this.pipelineManager.evaluate(
          tenantConfig.aiConfig,
          currentClient,
          currentState,
          currentState.pipelineState,
          tenantConfig,
          profile,
        );

        const previousStage = currentState.pipelineState;

        // Hold transition to BOOKING if packages haven't been checked or offered yet
        if (
          newEvaluatedStage === 'BOOKING' &&
          previousStage === 'PRESENTING' &&
          (currentState.packageCheckPending ||
            (currentState.packagesFound && !currentState.packageOffered))
        ) {
          // Stay in PRESENTING — let the AI offer packages first
          this.logger.debug(
            '[SalesMachine] Holding PRESENTING→BOOKING transition: packages not yet offered',
          );
        } else if (newEvaluatedStage !== currentState.pipelineState) {
          currentState.pipelineState = newEvaluatedStage;
        }

        const profCount = await this.countActiveProfessionals(
          tenantId,
          currentState.selectedServiceIds,
        );

        const availableProfs = await this.getActiveProfessionals(
          tenantId,
          currentState.selectedServiceIds,
        );

        const newSystemPrompt = await this.promptBuilder.buildSystemPrompt(
          tenantId,
          clientPhone,
          currentState,
          currentClient,
          currentState.pipelineState,
          profCount,
          availableProfs,
        );

        aiMessages[0] = { role: 'system', content: newSystemPrompt };

        availableTools = this.getAvailableTools(
          currentState.pipelineState,
          tenantConfig.aiConfig,
          this.pipelineManager.hasValidName(currentClient),
          tenantId,
        );

        // Instruções internas para manter o fluxo sem expor etapas ao cliente.
        let stageTransitionNote =
          '[SYSTEM] Dados atualizados. Continue de forma natural, sem mencionar etapas, transições ou processos internos ao cliente.';

        // Package check pending: instruct AI to check packages before advancing
        if (currentState.packageCheckPending) {
          stageTransitionNote = `[SYSTEM] Service selected successfully. Call list_service_packages to check if packages are available. If found, briefly mention the option to the client without being pushy. Then proceed to scheduling.`;
        } else if (currentState.packagesFound && !currentState.packageOffered) {
          // Packages were found by list_service_packages but not yet presented
          currentState.packageOffered = true; // Mark as offered to prevent loop
          stageTransitionNote = `[SYSTEM] Pacotes foram encontrados para este serviço. Mencione brevemente que existem pacotes disponíveis caso o cliente tenha interesse, mas NÃO pressione. Se o cliente demonstrar interesse, forneça detalhes. Caso contrário, prossiga para o agendamento.`;
        } else if (previousStage !== currentState.pipelineState) {
          if (
            previousStage === 'PRESENTING' &&
            currentState.pipelineState === 'BOOKING'
          ) {
            const hasDateAndTimeAlreadyProvided =
              !!currentState.selectedDate &&
              (!!currentState.selectedTime || !!currentState.selectedPeriod);

            if (hasDateAndTimeAlreadyProvided) {
              stageTransitionNote =
                '[SYSTEM] O cliente já confirmou serviço e já informou data/horário. ' +
                'NÃO repita a pergunta de data/hora. Chame get_available_slots imediatamente usando selectedDate, selectedTime/selectedPeriod e selectedServiceIds. ' +
                'Se o horário exato estiver disponível, apresente resumo final e peça confirmação final; se não estiver, ofereça alternativas próximas. ' +
                'Nunca use frases de bastidor como "vamos direto", "agora estamos na etapa" ou similares.';
            } else {
              stageTransitionNote =
                availableProfs.length > 1
                  ? `[SYSTEM] ${availableProfs.length} profissionais disponíveis. Pergunte ao cliente qual profissional prefere ANTES de perguntar data/hora, sem comentar mudança de etapa.`
                  : `[SYSTEM] Serviço confirmado. Pergunte ao cliente data/hora para agendar, sem comentar mudança de etapa.`;
            }
          } else if (
            previousStage === 'QUALIFYING' &&
            currentState.pipelineState === 'BOOKING'
          ) {
            stageTransitionNote = `[SYSTEM] Triagem concluída e serviço já selecionado. Chame get_available_slots para verificar a disponibilidade do horário solicitado pelo cliente. Não mencione etapa interna.`;
          } else if (
            previousStage === 'QUALIFYING' &&
            currentState.pipelineState === 'PRESENTING'
          ) {
            const supportsCategoryFlow = availableTools.some(
              (t) => t.function.name === 'list_service_categories',
            );
            stageTransitionNote = supportsCategoryFlow
              ? `[SYSTEM] Triagem concluída. Chame list_service_categories e apresente categorias primeiro, sem mencionar transição interna.`
              : `[SYSTEM] Triagem concluída. Chame list_services para apresentar serviços, sem mencionar transição interna.`;
          } else if (
            previousStage === 'GATHERING' &&
            currentState.pipelineState === 'PRESENTING'
          ) {
            const supportsCategoryFlow = availableTools.some(
              (t) => t.function.name === 'list_service_categories',
            );

            if (hasSpecificServiceIntent) {
              stageTransitionNote = `[SYSTEM] Cliente mencionou serviço. Chame list_services, encontre o serviço e apresente, sem mencionar etapa interna.`;
            } else if (supportsCategoryFlow) {
              stageTransitionNote = `[SYSTEM] Chame list_service_categories e apresente as categorias antes de listar serviços, sem mencionar etapa interna.`;
            } else {
              stageTransitionNote = `[SYSTEM] Pergunte o que o cliente deseja agendar. Aguarde resposta antes de chamar list_services, sem mencionar etapa interna.`;
            }
          } else if (
            previousStage === 'GATHERING' &&
            currentState.pipelineState === 'QUALIFYING'
          ) {
            stageTransitionNote = `[SYSTEM] Nome confirmado. Prossiga com perguntas de triagem sem mencionar transição interna.`;
          }
        }

        aiMessages.push({
          role: 'system',
          content: stageTransitionNote,
        });
      }

      // ── GUARD: Após buy_package com sucesso, forçar pergunta sobre pagamento ──
      if (
        currentState.packageAccepted &&
        !currentState.packagePaymentAsked &&
        toolCallsMade.includes('buy_package')
      ) {
        const profile = this.profileResolver.resolve(tenantConfig);
        aiMessages.push({
          role: 'system',
          content:
            '[AÇÃO OBRIGATÓRIA] O pacote foi comprado com sucesso. Agora você DEVE perguntar ao cliente: ' +
            `"Gostaria de receber o *link de pagamento* ou prefere *pagar ao chegar n${profile.article} ${profile.establishmentLabel}*?" ` +
            'NÃO prossiga para o agendamento antes de resolver a forma de pagamento do pacote. ' +
            'Se o pacote já gerou um link de pagamento, envie o link ao cliente.',
        });
      }

      // ── FALLBACK ESCALATION: 3+ failures → suggest human ──
      if (toolFailures >= 3) {
        aiMessages.push({
          role: 'system',
          content:
            '[ATENÇÃO] Múltiplas operações falharam. Sugira ao cliente que entre em contato ' +
            'diretamente com o estabelecimento ou use request_human para transferir.',
        });
      }

      // ── GREETING REMINDER: injeta lembrete após tool results para que o LLM
      // não "esqueça" a saudação ao focar nos dados retornados pelas tools ──
      if (!currentState.greeted && toolCallsMade.length > 0) {
        aiMessages.push({
          role: 'system',
          content:
            '[INSTRUÇÃO INTERNA — NÃO mencione isto ao cliente] ' +
            'Inclua uma saudação calorosa no início da resposta (ex: "Bom dia! 😊") e se apresente antes de qualquer informação. ' +
            'Combine saudação + conteúdo útil em uma só resposta. ' +
            'NÃO peça desculpas, NÃO diga "você tem razão", NÃO reconheça esta instrução.',
        });
      }

      if (aiRounds === 5 && !finalResponse) {
        const finalTry = await this.llm.call({
          messages: [
            ...aiMessages,
            {
              role: 'system',
              content:
                'LIMIT REACHED. Generate a final response to the user now. Do NOT call tools.',
            },
          ],
          temperature: 0,
          metadata: {
            tenantId,
            clientPhone,
            intent: this.intent,
          },
          tools: [],
        });
        if (finalTry.usage) {
          usageAcc.promptTokens += finalTry.usage.promptTokens ?? 0;
          usageAcc.completionTokens += finalTry.usage.completionTokens ?? 0;
          usageAcc.cacheWriteTokens += finalTry.usage.cacheWriteTokens ?? 0;
          usageAcc.cacheReadTokens += finalTry.usage.cacheReadTokens ?? 0;
          usageAcc.totalTokens += finalTry.usage.totalTokens ?? 0;
          usageAcc.llmCalls++;
        }
        finalResponse = finalTry.content ?? '';
      }
    }

    // Se finalResponse está vazia mas temos texto acumulado de rounds intermediários,
    // usar o texto acumulado como fallback (evita vacuum)
    if (!finalResponse?.trim() && accumulatedTextParts.length > 0) {
      this.logger.warn(
        `[SalesMachine] Using accumulated text from intermediate rounds as fallback (${accumulatedTextParts.length} parts)`,
      );
      finalResponse = accumulatedTextParts[accumulatedTextParts.length - 1];
    }

    if (finalResponse) {
      currentState.greeted = true;
    }

    // ── GUARD FINAL: Verificação no banco de dados contra falso positivo ──
    // Se a resposta afirma que agendamento foi confirmado mas create_appointment não foi chamado,
    // verificar no banco se realmente existe um appointment recente para este cliente.
    if (
      finalResponse &&
      !toolCallsMade.includes('create_appointment') &&
      !currentState.hasConfirmedSummary
    ) {
      const lower = finalResponse.toLowerCase();
      const claimsDone =
        (lower.includes('confirmado') ||
          lower.includes('está marcado') ||
          lower.includes('foi marcado') ||
          (lower.includes('reagendamento') && lower.includes('confirmado'))) &&
        !lower.includes('posso confirmar') &&
        !lower.includes('deseja confirmar');

      if (claimsDone) {
        // Verificar se há agendamento criado nos últimos 2 minutos para este cliente
        const recentAppt = await this.prisma.appointment.findFirst({
          where: {
            tenantId,
            client: { phone: clientPhone },
            status: { in: ['SCHEDULED', 'CONFIRMED'] },
            createdAt: { gte: new Date(Date.now() - 2 * 60 * 1000) },
          },
        });

        if (!recentAppt) {
          this.logger.error(
            `[SalesMachine] FALSE POSITIVE BLOCKED: Response claims appointment confirmed but NO recent appointment found in DB for ${clientPhone}`,
          );
          finalResponse =
            'Para prosseguir com seu agendamento, preciso verificar os horários disponíveis. ' +
            'Qual data e horário você gostaria? 😊';
        }
      }
    }

    return {
      finalResponse,
      updatedState: currentState,
      toolCallsMade,
      usage: usageAcc,
    };
  }

  private getAvailableTools(
    stage: string,
    aiConfig: any,
    nameAlreadySaved: boolean,
    tenantId: string,
  ): any[] {
    const all = [...this.toolExecutor.getToolDefinitions(tenantId)];
    const allowed = getSalesStageToolNames(stage, {
      aiConfig,
      nameAlreadySaved,
    });
    return all.filter((t) => allowed.includes(t.function.name));
  }

  private extractServicesFromListResult(
    toolResult: any,
  ): Array<{ serviceId?: string; id?: string; name?: string }> {
    if (Array.isArray(toolResult)) return toolResult;
    if (toolResult && Array.isArray(toolResult.services)) {
      return toolResult.services;
    }
    return [];
  }

  private parseToolResult(raw: string): any {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private formatCurrency(value: any): string {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 'R$ -';
    if (Math.abs(numeric) < 0.000001) return 'Gratuito';
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      maximumFractionDigits: 2,
    }).format(numeric);
  }

  private buildCategoriesText(
    categories: Array<{
      name?: string;
      servicesCount?: number;
      services?: any[];
    }>,
  ): string {
    const lines: string[] = ['Temos serviços nestas categorias:', ''];

    categories.forEach((category, index) => {
      const count =
        typeof category.servicesCount === 'number'
          ? category.servicesCount
          : Array.isArray(category.services)
            ? category.services.length
            : 0;
      const suffix = count === 1 ? 'serviço' : 'serviços';
      lines.push(
        `${index + 1}. 📂 *${category.name || 'Categoria'}* — ${count} ${suffix}`,
      );
    });

    lines.push('');
    lines.push(
      'Me diga qual categoria você prefere para eu te mostrar os serviços.',
    );
    return lines.join('\n');
  }

  private buildServicesText(
    services: Array<{
      serviceId?: string;
      id?: string;
      name?: string;
      durationMin?: number;
      price?: any;
    }>,
    options?: {
      categoryName?: string;
      noCategoriesFallback?: boolean;
    },
  ): string {
    const categoryName = options?.categoryName?.trim();
    const noCategoriesFallback = !!options?.noCategoriesFallback;

    const lines: string[] = [];

    if (categoryName) {
      lines.push(`Aqui estão os serviços de *${categoryName}*:`, '');
    } else if (noCategoriesFallback) {
      lines.push(
        'No momento não temos categorias com serviços ativos.',
        'Vou te mostrar os serviços disponíveis:',
        '',
      );
    } else {
      lines.push('Temos estes serviços disponíveis:', '');
    }

    services.forEach((service, index) => {
      const durationLabel =
        typeof service.durationMin === 'number'
          ? `${service.durationMin} min`
          : 'duração a confirmar';
      lines.push(
        `${index + 1}. *${service.name || 'Serviço'}* — ${durationLabel} — ${this.formatCurrency(service.price)}`,
      );
    });

    lines.push('');
    lines.push('Qual desses serviços você quer agendar?');
    return lines.join('\n');
  }

  private normalizeCategoryText(value: string): string {
    return (value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private resolveCategorySelectionFromText(
    latestUserText: string,
    categories: Array<{ id?: string; name?: string }>,
  ): { id: string; name: string } | null {
    if (!latestUserText || !Array.isArray(categories) || !categories.length) {
      return null;
    }

    const normalized = this.normalizeCategoryText(latestUserText);
    if (!normalized) return null;

    const genericInputs = new Set([
      'categoria',
      'categorias',
      'servico',
      'servicos',
      'agendar',
      'marcar',
      'horario',
      'sessao',
      'consulta',
      'boa tarde',
      'bom dia',
      'boa noite',
      'oi',
      'ola',
    ]);
    if (genericInputs.has(normalized)) return null;

    // Escolha numérica do menu (ex.: "2", "opção 2", "categoria 3")
    const numberMatch = normalized.match(/\b(\d{1,2})\b/);
    if (numberMatch) {
      const choice = Number(numberMatch[1]);
      if (
        Number.isFinite(choice) &&
        choice >= 1 &&
        choice <= categories.length
      ) {
        const selected = categories[choice - 1];
        if (selected?.id && selected?.name) {
          return { id: selected.id, name: selected.name };
        }
      }
    }

    type Candidate = { id: string; name: string; score: number };
    const candidates: Candidate[] = [];

    const textTokens = normalized
      .split(' ')
      .filter((token) => token.length >= 3);

    for (const category of categories) {
      if (!category?.id || !category?.name) continue;
      const categoryNorm = this.normalizeCategoryText(category.name);
      if (!categoryNorm) continue;

      if (normalized === categoryNorm) {
        return { id: category.id, name: category.name };
      }

      let score = 0;

      if (
        normalized.length >= 4 &&
        (categoryNorm.includes(normalized) || normalized.includes(categoryNorm))
      ) {
        score += 3;
      }

      if (
        categoryNorm.includes('outros servicos') &&
        /\boutros?\b|\bsem categoria\b/.test(normalized)
      ) {
        score += 4;
      }

      const categoryTokens = categoryNorm
        .split(' ')
        .filter((token) => token.length >= 3);

      let overlap = 0;
      for (const token of textTokens) {
        if (categoryTokens.includes(token)) overlap++;
      }

      if (overlap > 0) {
        score += overlap * 1.5;
      }

      if (score > 0) {
        candidates.push({ id: category.id, name: category.name, score });
      }
    }

    if (!candidates.length) return null;

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    return best.score >= 2 ? { id: best.id, name: best.name } : null;
  }

  private async buildMandatoryCatalogResponse(params: {
    tenantId: string;
    clientPhone: string;
    state: any;
    isSimulation: boolean;
    useCategoriesFirst: boolean;
    latestUserText: string;
  }): Promise<{ response: string; executedTools: string[] }> {
    const executedTools: string[] = [];

    if (params.useCategoriesFirst) {
      const rawCategories = await this.toolExecutor.execute(
        params.tenantId,
        params.clientPhone,
        'list_service_categories',
        {
          phone: params.clientPhone,
          state: params.state,
          isSimulation: params.isSimulation,
        },
      );
      executedTools.push('list_service_categories');

      const parsedCategories = this.parseToolResult(rawCategories);
      const categories = Array.isArray(parsedCategories)
        ? parsedCategories
        : [];

      if (categories.length > 0) {
        const selectedCategory = this.resolveCategorySelectionFromText(
          params.latestUserText,
          categories,
        );

        if (selectedCategory) {
          params.state.selectedCategoryId = selectedCategory.id;
          params.state.selectedCategoryName = selectedCategory.name;

          const rawServicesByCategory = await this.toolExecutor.execute(
            params.tenantId,
            params.clientPhone,
            'list_services',
            {
              categoryId: selectedCategory.id,
              phone: params.clientPhone,
              state: params.state,
              isSimulation: params.isSimulation,
            },
          );
          executedTools.push('list_services');

          const parsedByCategory = this.parseToolResult(rawServicesByCategory);
          const servicesByCategory =
            this.extractServicesFromListResult(parsedByCategory);

          if (servicesByCategory.length > 0) {
            return {
              response: this.buildServicesText(servicesByCategory as any, {
                categoryName: selectedCategory.name,
              }),
              executedTools,
            };
          }

          return {
            response:
              `No momento não encontrei serviços ativos na categoria *${selectedCategory.name}*. ` +
              'Se quiser, posso te mostrar as outras categorias.',
            executedTools,
          };
        }

        return {
          response: this.buildCategoriesText(categories),
          executedTools,
        };
      }
    }

    const rawServices = await this.toolExecutor.execute(
      params.tenantId,
      params.clientPhone,
      'list_services',
      {
        phone: params.clientPhone,
        state: params.state,
        isSimulation: params.isSimulation,
      },
    );
    executedTools.push('list_services');

    const parsedServices = this.parseToolResult(rawServices);
    const services = this.extractServicesFromListResult(parsedServices);

    if (!services.length) {
      return {
        response:
          'No momento não encontrei serviços ativos para agendamento. Se quiser, posso te avisar assim que o catálogo for atualizado.',
        executedTools,
      };
    }

    return {
      response: this.buildServicesText(services as any, {
        noCategoriesFallback: params.useCategoriesFirst,
      }),
      executedTools,
    };
  }

  /**
   * Detecta se o texto do usuário contém intenção de serviço específico.
   * Usado para decidir se a IA deve perguntar "como posso ajudar?" ou já listar/selecionar o serviço.
   */
  /**
   * Detecta se o texto do usuário contém menção a um serviço ESPECÍFICO.
   * NÃO inclui palavras genéricas de agendamento (agendar, horário, marcar, serviço)
   * pois elas indicam INTENÇÃO de agendar, não QUAL serviço o cliente quer.
   */
  private detectServiceIntent(text: string): boolean {
    const normalized = (text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const genericBookingIntent =
      /^(?:gostaria\s+de\s+|quero\s+|preciso\s+)?(?:agendar|marcar)(?:\s+(?:um|uma|o|a))?(?:\s+(?:sessao|consulta|horario|atendimento))?[\s,!.?]*$/.test(
        normalized,
      );
    if (genericBookingIntent) return false;

    const serviceKeywords = [
      // Climatizacao / HVAC
      'instalacao',
      'instalar',
      'split',
      'multi split',
      'multisplit',
      'vrf',
      'cassete',
      'piso teto',
      'btu',
      'dimensionamento',
      'visita tecnica',
      'vistoria tecnica',
      'infraestrutura',
      'dreno',
      'tubulacao',
      'linha frigorigena',
      'carga de gas',
      'gas refrigerante',
      'vazamento',
      'compressor',
      'evaporadora',
      'condensadora',
      'manutencao',
      'preventiva',
      'corretiva',
      'higienizacao',
      'limpeza tecnica',
      'pmoc',
      'laudo',
      'comissionamento',
      'contrato de manutencao',
      // Genericos de servico
      'orcamento',
      'servico',
      'atendimento tecnico',
    ];
    return serviceKeywords.some((kw) => normalized.includes(kw));
  }
}
