import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateQuoteFlowTemplateDto,
  QuoteFieldDependencyConditionType,
  QuoteFlowTransitionConditionType,
} from './dto/create-quote-flow-template.dto';
import { UpsertQuotePriceRuleDto } from './dto/upsert-quote-price-rule.dto';
import { CreateQuoteDraftDto } from './dto/create-quote-draft.dto';
import { ListQuoteDraftsQueryDto } from './dto/list-quote-drafts-query.dto';
import { UpdateQuoteStatusDto } from './dto/update-quote-status.dto';
import {
  PaymentType,
  Prisma,
  QuoteAnswerType,
  QuoteApprovalStatus,
  QuoteConversationStatus,
  QuoteFieldDependencyConditionType as PrismaQuoteFieldDependencyConditionType,
  QuoteFieldValueSource,
  QuoteStatus,
  WorkflowExecutionMode as PrismaWorkflowExecutionMode,
} from '@prisma/client';
import { CalculateQuoteDto } from './dto/calculate-quote.dto';
import { QuoteCalculationService } from './quote-calculation.service';
import { AdvanceQuoteConversationDto } from './dto/advance-quote-conversation.dto';
import { GenerateQuotePdfDto } from './dto/generate-quote-pdf.dto';
import { QuotePdfService } from './quote-pdf.service';
import { ApproveQuoteDto } from './dto/approve-quote.dto';
import { AppointmentService } from '../appointment/appointment.service';
import { CreateAppointmentDto } from '../appointment/dto/create-appointment.dto';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { ScheduleQuoteDraftDto } from './dto/schedule-quote-draft.dto';
import { buildHvacQuoteFlowPreset } from './presets/hvac-flow.preset';
import { buildInstallationQuoteFlowPreset } from './presets/installation-flow.preset';
import { QuoteFieldExtractorService } from './engine/quote-field-extractor.service';
import { QuoteMissingFieldResolverService } from './engine/quote-missing-field-resolver.service';
import { QuoteNextQuestionGeneratorService } from './engine/quote-next-question-generator.service';
import { QuoteAnswerValidatorService } from './engine/quote-answer-validator.service';
import { QuoteStepInfo, QuoteWorkflowField } from './engine/quote-engine.types';
import {
  QUOTE_APPOINTMENT_QUEUE,
  QUOTE_APPOINTMENT_SCHEDULE_JOB,
  QUOTE_NOTIFY_APPROVED_JOB,
  QUOTE_NOTIFY_QUEUE,
  QUOTE_NOTIFY_SCHEDULED_JOB,
  QUOTE_PDF_GENERATE_JOB,
  QUOTE_PDF_QUEUE,
} from './queue/quote-queue.constants';
import {
  QuoteNotifyApprovedJobPayload,
  QuoteNotifyScheduledJobPayload,
  QuotePdfJobPayload,
  QuoteScheduleDraftJobPayload,
} from './queue/quote-queue.types';
import type { MastraOrchestratorService } from '../mastra/mastra-orchestrator.service';

type QuoteItemPricingInput = {
  description?: string;
  quantity: number;
  unitPrice?: number;
  serviceId?: string;
  priceRuleId?: string;
  selectedVariantIds?: string[];
  metadata?: Record<string, unknown>;
};

type QuoteItemVariantSnapshot = {
  serviceVariantId?: string;
  name: string;
  code?: string | null;
  priceDelta: number;
  metadata?: Record<string, unknown>;
};

type ResolvedQuoteDraftItem = {
  description: string;
  quantity: number;
  unitPrice: number;
  serviceId?: string;
  priceRuleId?: string;
  metadata?: Record<string, unknown>;
  selectedVariants?: QuoteItemVariantSnapshot[];
};

type QuoteFlowStepTransition = {
  targetStepKey: string;
  conditionType: QuoteFlowTransitionConditionType;
  expectedValue?: string;
  priority: number;
};

type QuoteTemplateFieldInput = {
  key: string;
  label: string;
  answerType: QuoteAnswerType;
  isRequired: boolean;
  order: number;
  sourceStepKey?: string;
  config?: Record<string, unknown>;
  dependencies: Array<{
    dependsOnFieldKey: string;
    conditionType: QuoteFieldDependencyConditionType;
    expectedValue?: string;
  }>;
};

type QuoteTemplatePhaseInput = {
  key: string;
  name: string;
  purposePrompt?: string;
  order: number;
  allowReturn: boolean;
  availableTools: string[];
  exitConditions?: Record<string, unknown>;
};

type FlowStepWithOptions = {
  key: string;
  title: string;
  question: string;
  answerType: QuoteAnswerType;
  isRequired: boolean;
  order: number;
  options: Array<{
    label: string;
    value: string;
    order: number;
    metadata?: Prisma.JsonValue;
  }>;
  config?: Prisma.JsonValue;
};

type AsyncRolloutDecision = {
  enabled: boolean;
  mode: 'sync' | 'async_full' | 'async_canary';
  canaryPercent: number;
  bucket: number;
  reason: string;
};

@Injectable()
export class QuoteService {
  private readonly logger = new Logger(QuoteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly calculationService: QuoteCalculationService,
    private readonly quotePdfService: QuotePdfService,
    private readonly appointmentService: AppointmentService,
    private readonly whatsappService: WhatsappService,
    @Inject('MASTRA_ORCHESTRATOR')
    private readonly mastraOrchestrator: MastraOrchestratorService,
    private readonly quoteFieldExtractorService: QuoteFieldExtractorService,
    private readonly quoteMissingFieldResolverService: QuoteMissingFieldResolverService,
    private readonly quoteNextQuestionGeneratorService: QuoteNextQuestionGeneratorService,
    private readonly quoteAnswerValidatorService: QuoteAnswerValidatorService,
    @InjectQueue(QUOTE_PDF_QUEUE)
    private readonly quotePdfQueue: Queue<QuotePdfJobPayload>,
    @InjectQueue(QUOTE_NOTIFY_QUEUE)
    private readonly quoteNotifyQueue: Queue<
      QuoteNotifyApprovedJobPayload | QuoteNotifyScheduledJobPayload
    >,
    @InjectQueue(QUOTE_APPOINTMENT_QUEUE)
    private readonly quoteAppointmentQueue: Queue<QuoteScheduleDraftJobPayload>,
  ) {}

  async calculate(tenantId: string, dto: CalculateQuoteDto) {
    const resolvedItems = await this.resolveQuoteItemsPricing(
      tenantId,
      dto.items,
    );

    return this.calculationService.calculate(
      resolvedItems,
      dto.displacementFee,
      dto.discountTotal,
    );
  }

  async createFlowTemplate(tenantId: string, dto: CreateQuoteFlowTemplateDto) {
    const serviceVariantIds = this.extractServiceVariantIdsFromTemplate(dto);
    await this.assertServiceVariantsBelongToTenant(tenantId, serviceVariantIds);
    this.assertValidFlowTemplateDefinition(dto);

    const sortedSteps = [...dto.steps].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0),
    );
    const normalizedPhases = this.buildNormalizedTemplatePhases(
      dto,
      sortedSteps,
    );
    const normalizedFields = this.buildNormalizedTemplateFields(
      dto,
      sortedSteps,
    );
    const effectiveEntryStepKey = String(
      dto.entryStepKey || sortedSteps[0]?.key || '',
    ).trim();

    const templateId = await this.prisma.$transaction(async (tx) => {
      const template = await tx.quoteFlowTemplate.create({
        data: {
          tenantId,
          name: dto.name,
          description: dto.description,
          version: dto.version ?? 1,
          isActive: dto.isActive ?? true,
          priority: dto.priority ?? 100,
          triggerIntents: this.sanitizeStringArray(dto.triggerIntents),
          triggerKeywords: this.sanitizeStringArray(dto.triggerKeywords),
          entryStepKey: effectiveEntryStepKey || null,
          entryPhaseKey:
            String(
              dto.entryPhaseKey || normalizedPhases[0]?.key || '',
            ).trim() || null,
          publishedAt: dto.isActive === false ? null : new Date(),
        },
      });

      const phaseKeyToId = new Map<string, string>();
      for (
        let phaseIndex = 0;
        phaseIndex < normalizedPhases.length;
        phaseIndex++
      ) {
        const phase = normalizedPhases[phaseIndex];
        const createdPhase = await tx.quoteFlowPhase.create({
          data: {
            templateId: template.id,
            key: phase.key,
            name: phase.name,
            purposePrompt: phase.purposePrompt,
            order: phase.order ?? phaseIndex,
            allowReturn: phase.allowReturn,
            availableTools: phase.availableTools,
            exitConditions: this.toJsonValue(phase.exitConditions),
          },
        });
        phaseKeyToId.set(phase.key, createdPhase.id);
      }

      const stepKeys = new Set(sortedSteps.map((step) => step.key));

      for (let stepIndex = 0; stepIndex < sortedSteps.length; stepIndex++) {
        const step = sortedSteps[stepIndex];
        const sortedOptions = [...(step.options ?? [])].sort(
          (a, b) => (a.order ?? 0) - (b.order ?? 0),
        );
        const transitions = this.buildNormalizedStepTransitions(step);
        this.assertTransitionTargetsExist(step.key, transitions, stepKeys);

        await tx.quoteFlowStep.create({
          data: {
            templateId: template.id,
            phaseId:
              phaseKeyToId.get(
                String(
                  step.phaseKey ||
                    this.inferDefaultPhaseKeyFromStep(step, stepIndex),
                ).trim(),
              ) || null,
            key: step.key,
            title: step.title,
            question: step.question,
            answerType: step.answerType ?? 'TEXT',
            executionMode: this.normalizeExecutionMode(step.executionMode),
            isRequired: step.isRequired ?? true,
            order: step.order ?? stepIndex,
            config: this.toJsonValue(
              this.mergeStepConfigWithTransitions(step.config, transitions),
            ),
            options:
              sortedOptions.length > 0
                ? {
                    create: sortedOptions.map((option, optionIndex) => ({
                      serviceVariantId: option.serviceVariantId,
                      label: option.label,
                      value: option.value,
                      order: option.order ?? optionIndex,
                      priceDelta: option.priceDelta,
                      metadata: this.toJsonValue(
                        this.mergeOptionMetadata(
                          option.metadata,
                          option.nextStepKey,
                        ),
                      ),
                    })),
                  }
                : undefined,
          },
        });
      }

      for (
        let fieldIndex = 0;
        fieldIndex < normalizedFields.length;
        fieldIndex++
      ) {
        const field = normalizedFields[fieldIndex];
        await tx.quoteFlowField.create({
          data: {
            templateId: template.id,
            key: field.key,
            label: field.label,
            answerType: field.answerType,
            isRequired: field.isRequired,
            order: field.order ?? fieldIndex,
            sourceStepKey: field.sourceStepKey,
            config: this.toJsonValue(field.config),
            dependencies:
              field.dependencies.length > 0
                ? {
                    create: field.dependencies.map((dependency) => ({
                      dependsOnFieldKey: dependency.dependsOnFieldKey,
                      conditionType:
                        dependency.conditionType as PrismaQuoteFieldDependencyConditionType,
                      expectedValue: dependency.expectedValue,
                    })),
                  }
                : undefined,
          },
        });
      }

      return template.id;
    });

    return this.findFlowTemplateById(tenantId, templateId);
  }

  async listFlowTemplates(tenantId: string) {
    const templates = await this.prisma.quoteFlowTemplate.findMany({
      where: { tenantId },
      orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
      include: {
        phases: {
          orderBy: { order: 'asc' },
        },
        steps: {
          orderBy: { order: 'asc' },
          include: {
            phase: {
              select: {
                key: true,
              },
            },
            options: {
              orderBy: { order: 'asc' },
            },
          },
        },
        fields: {
          orderBy: { order: 'asc' },
          include: {
            dependencies: {
              orderBy: { createdAt: 'asc' },
            },
          },
        },
      },
    });

    return templates.map((template) => this.hydrateFlowTemplateGraph(template));
  }

  async validateFlowTemplate(tenantId: string, templateId: string) {
    const template = await this.findFlowTemplateById(tenantId, templateId);
    const steps = [...template.steps].sort((a, b) => a.order - b.order);

    const errors: string[] = [];
    const warnings: string[] = [];

    if (steps.length === 0) {
      errors.push('Template sem etapas.');
      return {
        templateId,
        valid: false,
        errors,
        warnings,
        stats: {
          steps: 0,
          transitions: 0,
          reachable: 0,
          terminalSteps: 0,
        },
      };
    }

    const stepMap = new Map(steps.map((step) => [step.key, step]));
    const entryStep = steps[0];
    const outgoingByStep = new Map<string, QuoteFlowStepTransition[]>();
    let transitionsCount = 0;

    for (const step of steps) {
      const transitions = this.resolveStepTransitions(step);
      outgoingByStep.set(step.key, transitions);
      transitionsCount += transitions.length;

      const hasDefaultTransition = transitions.some(
        (transition) => transition.conditionType === 'ALWAYS',
      );
      if (!hasDefaultTransition && transitions.length > 0) {
        warnings.push(
          `Etapa "${step.key}" nao possui transicao padrao (ALWAYS).`,
        );
      }

      for (const transition of transitions) {
        if (!stepMap.has(transition.targetStepKey)) {
          errors.push(
            `Transicao invalida em "${step.key}": destino "${transition.targetStepKey}" nao existe.`,
          );
        }
      }
    }

    const reachable = new Set<string>();
    const queue: string[] = [entryStep.key];

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current || reachable.has(current)) {
        continue;
      }

      reachable.add(current);
      const transitions = outgoingByStep.get(current) || [];
      for (const transition of transitions) {
        if (!reachable.has(transition.targetStepKey)) {
          queue.push(transition.targetStepKey);
        }
      }
    }

    const unreachableSteps = steps
      .map((step) => step.key)
      .filter((stepKey) => !reachable.has(stepKey));
    if (unreachableSteps.length > 0) {
      warnings.push(
        `Etapas sem caminho a partir da entrada (${entryStep.key}): ${unreachableSteps.join(', ')}`,
      );
    }

    const terminalSteps = steps.filter((step) => {
      const outgoing = outgoingByStep.get(step.key) || [];
      return outgoing.length === 0;
    });

    for (const terminalStep of terminalSteps) {
      if (this.isInformationalTerminalStep(terminalStep)) {
        errors.push(
          `Etapa terminal "${terminalStep.key}" parece informativa (ex: mensagem de envio) e nao representa coleta real. Remova essa etapa do fluxo e trate a mensagem como notificacao pos-conclusao.`,
        );
      }
    }

    if (terminalSteps.length === 0) {
      errors.push('Fluxo sem etapa terminal (toda etapa possui saída).');
    }

    return {
      templateId,
      valid: errors.length === 0,
      errors,
      warnings,
      stats: {
        steps: steps.length,
        transitions: transitionsCount,
        reachable: reachable.size,
        terminalSteps: terminalSteps.length,
      },
      entryStepKey: entryStep.key,
      terminalStepKeys: terminalSteps.map((step) => step.key),
    };
  }

  async applyHvacPreset(tenantId: string) {
    const payload = buildHvacQuoteFlowPreset();
    return this.createFlowTemplate(tenantId, payload);
  }

  async applyInstallationPreset(tenantId: string) {
    const payload = buildInstallationQuoteFlowPreset();
    return this.createFlowTemplate(tenantId, payload);
  }

  async upsertPriceRule(tenantId: string, dto: UpsertQuotePriceRuleDto) {
    return this.prisma.quotePriceRule.upsert({
      where: {
        tenantId_code: {
          tenantId,
          code: dto.code,
        },
      },
      create: {
        tenantId,
        code: dto.code,
        name: dto.name,
        scope: dto.scope ?? 'GLOBAL',
        ruleType: dto.ruleType,
        serviceId: dto.serviceId,
        unitPrice: dto.unitPrice,
        fixedAmount: dto.fixedAmount,
        minValue: dto.minValue,
        maxValue: dto.maxValue,
        multiplier: dto.multiplier,
        metadata: this.toJsonValue(dto.metadata),
        isActive: dto.isActive ?? true,
      },
      update: {
        name: dto.name,
        scope: dto.scope ?? 'GLOBAL',
        ruleType: dto.ruleType,
        serviceId: dto.serviceId,
        unitPrice: dto.unitPrice,
        fixedAmount: dto.fixedAmount,
        minValue: dto.minValue,
        maxValue: dto.maxValue,
        multiplier: dto.multiplier,
        metadata: this.toJsonValue(dto.metadata),
        isActive: dto.isActive ?? true,
      },
    });
  }

  async listPriceRules(tenantId: string) {
    return this.prisma.quotePriceRule.findMany({
      where: { tenantId },
      include: {
        service: {
          select: { id: true, name: true },
        },
      },
      orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
    });
  }

  async listServiceVariants(tenantId: string, serviceId?: string) {
    return this.prisma.serviceVariant.findMany({
      where: {
        tenantId,
        isActive: true,
        ...(serviceId ? { serviceId } : {}),
        service: {
          deletedAt: null,
        },
      },
      include: {
        service: {
          select: {
            id: true,
            name: true,
            price: true,
          },
        },
      },
      orderBy: [{ serviceId: 'asc' }, { order: 'asc' }, { name: 'asc' }],
    });
  }

  async createDraft(tenantId: string, dto: CreateQuoteDraftDto) {
    const [client, conversation, template] = await Promise.all([
      this.prisma.client.findFirst({
        where: { id: dto.clientId, tenantId, deletedAt: null },
        select: { id: true },
      }),
      dto.conversationId
        ? this.prisma.conversation.findFirst({
            where: { id: dto.conversationId, tenantId },
            select: { id: true },
          })
        : Promise.resolve(null),
      dto.templateId
        ? this.prisma.quoteFlowTemplate.findFirst({
            where: { id: dto.templateId, tenantId },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);

    if (!client) {
      throw new NotFoundException('Cliente não encontrado para o tenant atual');
    }

    if (dto.conversationId && !conversation) {
      throw new NotFoundException(
        'Conversa não encontrada para o tenant atual',
      );
    }

    if (dto.templateId && !template) {
      throw new NotFoundException('Template de fluxo não encontrado');
    }

    const resolvedItems = await this.resolveQuoteItemsPricing(
      tenantId,
      dto.items,
    );

    const totals = this.calculationService.calculate(
      resolvedItems,
      dto.displacementFee,
      dto.discountTotal,
    );

    const created = await this.prisma.quoteDraft.create({
      data: {
        tenantId,
        clientId: dto.clientId,
        conversationId: dto.conversationId,
        templateId: dto.templateId,
        currency: dto.currency ?? 'BRL',
        summary: dto.summary,
        assumptions: this.toJsonValue(dto.assumptions),
        requiresHumanReview: dto.requiresHumanReview ?? false,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : undefined,
        subtotal: totals.subtotal,
        displacementFee: totals.displacementFee,
        discountTotal: totals.discountTotal,
        totalAmount: totals.totalAmount,
        items: {
          create: totals.items.map((item) => ({
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            lineTotal: item.lineTotal,
            serviceId: item.serviceId,
            priceRuleId: item.priceRuleId,
            metadata: this.toJsonValue(item.metadata),
            selectedVariants:
              item.selectedVariants && item.selectedVariants.length > 0
                ? {
                    create: item.selectedVariants.map((variant) => ({
                      serviceVariantId: variant.serviceVariantId,
                      name: variant.name,
                      code: variant.code ?? undefined,
                      priceDelta: variant.priceDelta,
                      metadata: this.toJsonValue(variant.metadata),
                    })),
                  }
                : undefined,
          })),
        },
      },
      select: { id: true },
    });

    return this.findDraftById(tenantId, created.id);
  }

  async listDrafts(tenantId: string, query: ListQuoteDraftsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where = {
      tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.clientId ? { clientId: query.clientId } : {}),
    };

    const [data, total] = await Promise.all([
      this.prisma.quoteDraft.findMany({
        where,
        skip,
        take: limit,
        orderBy: { updatedAt: 'desc' },
        include: {
          client: {
            select: { id: true, name: true, phone: true },
          },
          items: {
            include: {
              selectedVariants: {
                include: {
                  serviceVariant: {
                    select: {
                      id: true,
                      name: true,
                      code: true,
                      priceDelta: true,
                    },
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.quoteDraft.count({ where }),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async findDraftById(tenantId: string, quoteId: string) {
    const draft = await this.prisma.quoteDraft.findFirst({
      where: { id: quoteId, tenantId },
      include: {
        client: {
          select: { id: true, name: true, phone: true, email: true },
        },
        items: {
          include: {
            service: {
              select: { id: true, name: true },
            },
            priceRule: {
              select: { id: true, code: true, name: true },
            },
            selectedVariants: {
              include: {
                serviceVariant: {
                  select: {
                    id: true,
                    name: true,
                    code: true,
                    priceDelta: true,
                  },
                },
              },
            },
          },
        },
        template: {
          select: { id: true, name: true, version: true },
        },
        approvals: {
          orderBy: { createdAt: 'desc' },
        },
        attachments: {
          orderBy: { uploadedAt: 'desc' },
        },
        pdfDocuments: {
          orderBy: { generatedAt: 'desc' },
        },
      },
    });

    if (!draft) {
      throw new NotFoundException('Pré-orçamento não encontrado');
    }

    return draft;
  }

  async updateStatus(
    tenantId: string,
    quoteId: string,
    dto: UpdateQuoteStatusDto,
  ) {
    const draft = await this.prisma.quoteDraft.findFirst({
      where: { id: quoteId, tenantId },
      select: { id: true },
    });

    if (!draft) {
      throw new NotFoundException('Pré-orçamento não encontrado');
    }

    const now = new Date();

    const statusData: {
      approvedAt?: Date | null;
      rejectedAt?: Date | null;
    } = {};

    if (dto.status === QuoteStatus.APPROVED) {
      statusData.approvedAt = now;
      statusData.rejectedAt = null;
    } else if (dto.status === QuoteStatus.REJECTED) {
      statusData.rejectedAt = now;
      statusData.approvedAt = null;
    }

    await this.prisma.quoteDraft.update({
      where: { id: quoteId },
      data: {
        status: dto.status,
        summary: dto.summary,
        ...statusData,
      },
    });

    return this.findDraftById(tenantId, quoteId);
  }

  async advanceConversation(
    tenantId: string,
    dto: AdvanceQuoteConversationDto,
  ) {
    const [client, conversation] = await Promise.all([
      this.prisma.client.findFirst({
        where: { id: dto.clientId, tenantId, deletedAt: null },
        select: { id: true },
      }),
      this.prisma.conversation.findFirst({
        where: { id: dto.conversationId, tenantId },
        select: { id: true },
      }),
    ]);

    if (!client) {
      throw new NotFoundException('Cliente não encontrado para o tenant atual');
    }

    if (!conversation) {
      throw new NotFoundException(
        'Conversa não encontrada para o tenant atual',
      );
    }

    const state = await this.prisma.quoteConversationState.upsert({
      where: { conversationId: dto.conversationId },
      create: {
        tenantId,
        clientId: dto.clientId,
        conversationId: dto.conversationId,
        templateId: dto.templateId,
        quoteDraftId: null,
        currentStepKey: null,
        currentStepOrder: 0,
        workflowVersion: null,
        pendingFieldKeys: [],
        lastAskedFieldKey: null,
        extractedContext: {},
        collectedAnswers: {},
        status: QuoteConversationStatus.IN_PROGRESS,
        ...(dto.intent ? { lastIntent: dto.intent } : {}),
      },
      update: {
        ...(dto.templateId ? { templateId: dto.templateId } : {}),
        ...(dto.intent ? { lastIntent: dto.intent } : {}),
      },
    });

    const requestedTemplateId = dto.templateId ?? state.templateId;
    const template = requestedTemplateId
      ? await this.prisma.quoteFlowTemplate.findFirst({
          where: { id: requestedTemplateId, tenantId },
          include: {
            steps: {
              orderBy: { order: 'asc' },
              include: {
                options: {
                  orderBy: { order: 'asc' },
                },
              },
            },
            fields: {
              orderBy: { order: 'asc' },
              include: {
                dependencies: {
                  orderBy: { createdAt: 'asc' },
                },
              },
            },
          },
        })
      : await this.prisma.quoteFlowTemplate.findFirst({
          where: {
            tenantId,
            isActive: true,
          },
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
          include: {
            steps: {
              orderBy: { order: 'asc' },
              include: {
                options: {
                  orderBy: { order: 'asc' },
                },
              },
            },
            fields: {
              orderBy: { order: 'asc' },
              include: {
                dependencies: {
                  orderBy: { createdAt: 'asc' },
                },
              },
            },
          },
        });

    if (requestedTemplateId && !template) {
      throw new NotFoundException('Template de fluxo não encontrado');
    }

    const steps = (template?.steps || []).map((step) => ({
      ...step,
      answerType: (step.answerType || 'TEXT') as QuoteAnswerType,
    })) as FlowStepWithOptions[];
    const orderedSteps = [...steps].sort((a, b) => a.order - b.order);
    const stepMap = this.buildStepInfoMap(orderedSteps);
    const workflowFields = this.buildRuntimeWorkflowFields(
      template?.fields || [],
      orderedSteps,
    );

    const collectedAnswers = this.toJsonObject(state.collectedAnswers);
    const extractedContext = this.toJsonObject(state.extractedContext);
    const fieldValueUpdates = new Map<
      string,
      {
        fieldId?: string;
        rawValue: string;
        normalizedValue?: unknown;
        confidence?: number;
        isValid: boolean;
        validationError?: string;
      }
    >();

    const inboundMessage = String(dto.inboundMessage || '').trim();
    const explicitAnswer = String(dto.answerValue || '').trim();
    const answerValue = explicitAnswer || inboundMessage;

    const currentStepOrder =
      state.currentStepOrder ?? orderedSteps[0]?.order ?? 0;
    const currentStepKey =
      state.currentStepKey ||
      orderedSteps.find((step) => step.order === currentStepOrder)?.key ||
      orderedSteps[0]?.key ||
      null;
    const currentStep = currentStepKey
      ? orderedSteps.find((step) => step.key === currentStepKey) || null
      : null;

    if (inboundMessage && workflowFields.length > 0) {
      const extractedFields =
        this.quoteFieldExtractorService.extractFromMessage(
          inboundMessage,
          workflowFields,
          stepMap,
        );

      for (const extractedField of extractedFields) {
        const field = workflowFields.find(
          (item) => item.key === extractedField.fieldKey,
        );
        if (!field) {
          continue;
        }

        const step = field.sourceStepKey
          ? stepMap.get(field.sourceStepKey)
          : undefined;
        const validation = this.quoteAnswerValidatorService.validate(
          field,
          extractedField.rawValue,
          step?.options || [],
        );
        if (!validation.isValid) {
          continue;
        }

        collectedAnswers[field.key] = extractedField.rawValue;
        extractedContext[field.key] = {
          source: 'extractor',
          confidence: extractedField.confidence,
          normalizedValue: validation.normalizedValue,
          rawValue: extractedField.rawValue,
        };

        fieldValueUpdates.set(field.key, {
          fieldId: field.id,
          rawValue: extractedField.rawValue,
          normalizedValue: validation.normalizedValue,
          confidence: extractedField.confidence,
          isValid: true,
        });
      }
    }

    if (dto.fieldValues && typeof dto.fieldValues === 'object') {
      for (const [fieldKey, rawInputValue] of Object.entries(dto.fieldValues)) {
        const field = workflowFields.find((item) => item.key === fieldKey);
        if (!field) {
          continue;
        }

        const rawValue = String(rawInputValue ?? '').trim();
        if (!rawValue) {
          continue;
        }

        const step = field.sourceStepKey
          ? stepMap.get(field.sourceStepKey)
          : undefined;
        const validation = this.quoteAnswerValidatorService.validate(
          field,
          rawValue,
          step?.options || [],
        );

        fieldValueUpdates.set(field.key, {
          fieldId: field.id,
          rawValue,
          normalizedValue: validation.normalizedValue,
          confidence: 1,
          isValid: validation.isValid,
          validationError: validation.error,
        });

        if (validation.isValid) {
          collectedAnswers[field.key] = rawValue;
          extractedContext[field.key] = {
            source: 'fieldValues',
            confidence: 1,
            normalizedValue: validation.normalizedValue,
            rawValue,
          };
        }
      }
    }

    let transitionSuggestedStepKey: string | null = null;
    if (answerValue && currentStep) {
      transitionSuggestedStepKey =
        this.resolveNextQuoteStep(currentStep, answerValue, orderedSteps)
          ?.key || null;

      const currentField = workflowFields.find(
        (field) =>
          field.sourceStepKey === currentStep.key ||
          field.key === currentStep.key,
      );

      if (currentField) {
        const validation = this.quoteAnswerValidatorService.validate(
          currentField,
          answerValue,
          currentStep.options.map((option) => ({
            label: option.label,
            value: option.value,
          })),
        );

        if (validation.isValid) {
          collectedAnswers[currentField.key] = answerValue;
          extractedContext[currentField.key] = {
            source: 'answer',
            confidence: 1,
            normalizedValue: validation.normalizedValue,
            rawValue: answerValue,
          };

          fieldValueUpdates.set(currentField.key, {
            fieldId: currentField.id,
            rawValue: answerValue,
            normalizedValue: validation.normalizedValue,
            confidence: 1,
            isValid: true,
          });
        } else {
          fieldValueUpdates.set(currentField.key, {
            fieldId: currentField.id,
            rawValue: answerValue,
            normalizedValue: null,
            confidence: 1,
            isValid: false,
            validationError: validation.error,
          });
        }
      } else if (currentStep) {
        collectedAnswers[currentStep.key] = answerValue;
      }
    }

    const draftStatus = state.quoteDraftId
      ? (
          await this.prisma.quoteDraft.findFirst({
            where: {
              id: state.quoteDraftId,
              tenantId,
            },
            select: {
              status: true,
            },
          })
        )?.status || null
      : null;

    const missingResult = this.quoteMissingFieldResolverService.resolve(
      workflowFields,
      collectedAnswers,
      {
        quoteStatus: draftStatus,
      },
    );

    const blockedField = missingResult.blockedFields[0] || null;
    const hasBlockedSensitiveFields = !!blockedField;

    let nextField = missingResult.nextField;
    if (transitionSuggestedStepKey) {
      const preferredField = missingResult.missingFields.find(
        (field) =>
          field.sourceStepKey === transitionSuggestedStepKey ||
          field.key === transitionSuggestedStepKey,
      );
      if (preferredField) {
        nextField = preferredField;
      }
    }

    if (!nextField && blockedField) {
      nextField = blockedField;
    }

    const nextStep = nextField
      ? this.resolveStepByField(nextField, orderedSteps)
      : null;

    const nextQuestion = hasBlockedSensitiveFields
      ? { question: null, suggestedOptions: [] as string[] }
      : this.quoteNextQuestionGeneratorService.generate(
          nextField,
          nextStep
            ? {
                key: nextStep.key,
                order: nextStep.order,
                question: nextStep.question,
                answerType: nextStep.answerType,
                options: nextStep.options.map((option) => ({
                  label: option.label,
                  value: option.value,
                })),
              }
            : null,
        );

    const isCompleted =
      missingResult.missingFields.length === 0 && !hasBlockedSensitiveFields;
    const nextStatus = isCompleted
      ? QuoteConversationStatus.COMPLETED
      : hasBlockedSensitiveFields
        ? draftStatus === QuoteStatus.SENT
          ? QuoteConversationStatus.WAITING_CUSTOMER
          : QuoteConversationStatus.WAITING_HUMAN
        : QuoteConversationStatus.WAITING_CUSTOMER;

    const updatedState = await this.prisma.quoteConversationState.update({
      where: { id: state.id },
      data: {
        ...(template ? { templateId: template.id } : {}),
        workflowVersion: template?.version ?? state.workflowVersion,
        currentStepOrder: nextStep?.order ?? orderedSteps.length,
        currentStepKey: nextStep?.key || null,
        pendingFieldKeys: [
          ...missingResult.missingFields.map((field) => field.key),
          ...missingResult.blockedFields.map((field) => field.key),
        ],
        lastAskedFieldKey: nextField?.key || null,
        extractedContext: extractedContext as Prisma.InputJsonValue,
        collectedAnswers: collectedAnswers as Prisma.InputJsonValue,
        status: nextStatus,
      },
    });

    await this.persistConversationFieldValues(
      tenantId,
      state.id,
      fieldValueUpdates,
    );

    return {
      state: updatedState,
      nextStep,
      nextField,
      nextQuestion: nextQuestion.question,
      suggestedOptions: nextQuestion.suggestedOptions,
      missingFields: missingResult.missingFields.map((field) => ({
        key: field.key,
        label: field.label,
        answerType: field.answerType,
      })),
      blockedFields: missingResult.blockedFields.map((field) => ({
        key: field.key,
        label: field.label,
        answerType: field.answerType,
      })),
      isCompleted,
    };
  }

  async generatePdf(
    tenantId: string,
    quoteId: string,
    dto: GenerateQuotePdfDto,
  ) {
    const pdfRollout = this.resolveAsyncRolloutDecision(
      quoteId,
      'QUOTE_ASYNC_PDF_ENABLED',
      'QUOTE_ASYNC_PDF_CANARY_PERCENT',
    );

    if (pdfRollout.enabled) {
      const job = await this.quotePdfQueue.add(
        QUOTE_PDF_GENERATE_JOB,
        {
          tenantId,
          quoteId,
          dto,
        },
        {
          attempts: 3,
          removeOnComplete: 200,
          removeOnFail: 500,
          backoff: {
            type: 'exponential',
            delay: 5000,
          },
        },
      );

      this.logger.log(
        `[quote][pdf][queue] tenant=${tenantId} quote=${quoteId} jobId=${String(job.id)} mode=${pdfRollout.mode} canary=${pdfRollout.canaryPercent}% bucket=${pdfRollout.bucket}`,
      );

      return {
        queued: true,
        queue: QUOTE_PDF_QUEUE,
        jobId: job.id,
        quoteId,
        rollout: pdfRollout,
      };
    }

    this.logger.log(
      `[quote][pdf][sync] tenant=${tenantId} quote=${quoteId} reason=${pdfRollout.reason}`,
    );

    return this.generatePdfSync(tenantId, quoteId, dto);
  }

  async processGeneratePdfJob(payload: QuotePdfJobPayload) {
    return this.generatePdfSync(payload.tenantId, payload.quoteId, payload.dto);
  }

  private async generatePdfSync(
    tenantId: string,
    quoteId: string,
    dto: GenerateQuotePdfDto,
  ) {
    const draft = await this.findDraftById(tenantId, quoteId);
    const pdfDocument = await this.quotePdfService.generateAndStore(
      tenantId,
      quoteId,
    );

    const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
    const rootUrl = appUrl.endsWith('/api') ? appUrl.slice(0, -4) : appUrl;
    const publicUrl = rootUrl
      ? `${rootUrl}${pdfDocument.fileUrl}`
      : pdfDocument.fileUrl;

    if (dto?.notifyClient && draft.client?.phone) {
      await this.whatsappService.sendText(
        draft.client.phone,
        this.buildQuotePdfReadyMessage(draft, publicUrl),
        tenantId,
        draft.conversationId ?? undefined,
      );

      await this.prisma.quotePdfDocument.update({
        where: { id: pdfDocument.id },
        data: { sentAt: new Date() },
      });
    }

    return {
      ...pdfDocument,
      publicUrl,
    };
  }

  async approveDraft(tenantId: string, quoteId: string, dto: ApproveQuoteDto) {
    return this.approveDraftByTenant(tenantId, quoteId, dto);
  }

  async approveDraftByTenant(
    tenantId: string,
    quoteId: string,
    dto: ApproveQuoteDto,
  ) {
    const quote = await this.prisma.quoteDraft.findFirst({
      where: { id: quoteId, tenantId },
      select: {
        id: true,
        clientId: true,
        conversationId: true,
        status: true,
      },
    });

    if (!quote) {
      throw new NotFoundException('Pré-orçamento não encontrado');
    }

    if (quote.status === QuoteStatus.APPROVED) {
      return {
        approval: null,
        appointment: null,
        quote: await this.findDraftById(tenantId, quoteId),
        alreadyApproved: true,
      };
    }

    const now = new Date();

    const approval = await this.prisma.quoteApproval.create({
      data: {
        quoteDraftId: quote.id,
        tenantId,
        clientId: quote.clientId,
        status: QuoteApprovalStatus.APPROVED,
        channel: dto.channel ?? 'DASHBOARD',
        approvedBy: dto.approvedBy || 'TENANT',
        clientMessage: dto.clientMessage,
        approvedAt: now,
        metadata: {
          stage: 'TENANT_APPROVAL',
        },
      },
    });

    await this.prisma.quoteDraft.update({
      where: { id: quote.id },
      data: {
        status: QuoteStatus.READY_TO_SEND,
        approvedAt: null,
        rejectedAt: null,
      },
    });

    await this.prisma.quoteConversationState.updateMany({
      where: {
        tenantId,
        OR: [
          { quoteDraftId: quote.id },
          quote.conversationId
            ? { conversationId: quote.conversationId }
            : { id: '__no-op__' },
        ],
      },
      data: {
        quoteDraftId: quote.id,
        status: QuoteConversationStatus.WAITING_HUMAN,
      },
    });

    return {
      approval,
      appointment: null,
      quote: await this.findDraftById(tenantId, quoteId),
    };
  }

  async markDraftAsSentToCustomer(
    tenantId: string,
    quoteId: string,
    dto: ApproveQuoteDto,
  ) {
    const quote = await this.prisma.quoteDraft.findFirst({
      where: { id: quoteId, tenantId },
      select: {
        id: true,
        clientId: true,
        conversationId: true,
        status: true,
      },
    });

    if (!quote) {
      throw new NotFoundException('Pré-orçamento não encontrado');
    }

    if (
      quote.status !== QuoteStatus.READY_TO_SEND &&
      quote.status !== QuoteStatus.SENT &&
      quote.status !== QuoteStatus.APPROVED
    ) {
      throw new BadRequestException(
        'Apenas pré-orçamentos prontos para envio podem ser marcados como enviados ao cliente',
      );
    }

    let approval: { id: string } | null = null;
    if (
      quote.status !== QuoteStatus.SENT &&
      quote.status !== QuoteStatus.APPROVED
    ) {
      approval = await this.prisma.quoteApproval.create({
        data: {
          quoteDraftId: quote.id,
          tenantId,
          clientId: quote.clientId,
          status: QuoteApprovalStatus.PENDING,
          channel: dto.channel ?? 'WHATSAPP',
          approvedBy: dto.approvedBy || 'TENANT',
          clientMessage: dto.clientMessage,
          metadata: {
            stage: 'CUSTOMER_WAITING',
          },
        },
        select: { id: true },
      });
    }

    if (quote.status !== QuoteStatus.APPROVED) {
      await this.prisma.quoteDraft.update({
        where: { id: quote.id },
        data: {
          status: QuoteStatus.SENT,
          approvedAt: null,
        },
      });
    }

    await this.prisma.quoteConversationState.updateMany({
      where: {
        tenantId,
        OR: [
          { quoteDraftId: quote.id },
          quote.conversationId
            ? { conversationId: quote.conversationId }
            : { id: '__no-op__' },
        ],
      },
      data: {
        quoteDraftId: quote.id,
        status: QuoteConversationStatus.WAITING_CUSTOMER,
      },
    });

    return {
      approval,
      appointment: null,
      quote: await this.findDraftById(tenantId, quoteId),
    };
  }

  async approveDraftByCustomer(
    tenantId: string,
    quoteId: string,
    dto: ApproveQuoteDto,
  ) {
    const quote = await this.prisma.quoteDraft.findFirst({
      where: { id: quoteId, tenantId },
      select: {
        id: true,
        clientId: true,
        conversationId: true,
        status: true,
        totalAmount: true,
        client: {
          select: {
            phone: true,
          },
        },
      },
    });

    if (!quote) {
      throw new NotFoundException('Pré-orçamento não encontrado');
    }

    if (quote.status === QuoteStatus.APPROVED) {
      await this.ensureQuotePaymentRecord(
        tenantId,
        quote.id,
        Number(quote.totalAmount || 0),
      );

      return {
        approval: null,
        appointment: null,
        quote: await this.findDraftById(tenantId, quoteId),
        alreadyApproved: true,
      };
    }

    if (
      quote.status !== QuoteStatus.READY_TO_SEND &&
      quote.status !== QuoteStatus.SENT
    ) {
      throw new BadRequestException(
        'A aprovação do cliente só pode ocorrer após revisão interna e envio ao cliente',
      );
    }

    const now = new Date();

    const approval = await this.prisma.quoteApproval.create({
      data: {
        quoteDraftId: quote.id,
        tenantId,
        clientId: quote.clientId,
        status: QuoteApprovalStatus.APPROVED,
        channel: dto.channel ?? 'WHATSAPP',
        approvedBy: dto.approvedBy || 'CUSTOMER',
        clientMessage: dto.clientMessage,
        approvedAt: now,
        metadata: {
          stage: 'CUSTOMER_APPROVAL',
        },
      },
    });

    await this.prisma.quoteDraft.update({
      where: { id: quote.id },
      data: {
        status: QuoteStatus.APPROVED,
        approvedAt: now,
        rejectedAt: null,
      },
    });

    await this.ensureQuotePaymentRecord(
      tenantId,
      quote.id,
      Number(quote.totalAmount || 0),
    );

    await this.prisma.quoteConversationState.updateMany({
      where: {
        tenantId,
        OR: [
          { quoteDraftId: quote.id },
          quote.conversationId
            ? { conversationId: quote.conversationId }
            : { id: '__no-op__' },
        ],
      },
      data: {
        quoteDraftId: quote.id,
        status: QuoteConversationStatus.WAITING_CUSTOMER,
      },
    });

    await this.resumeQuoteConversationAfterCustomerApproval({
      tenantId,
      quoteDraftId: quote.id,
      conversationId: quote.conversationId,
      fallbackClientPhone: quote.client?.phone || null,
    });

    return {
      approval,
      appointment: null,
      quote: await this.findDraftById(tenantId, quoteId),
    };
  }

  private async ensureQuotePaymentRecord(
    tenantId: string,
    quoteDraftId: string,
    amount: number,
  ) {
    const existing = await this.prisma.payment.findFirst({
      where: {
        tenantId,
        quoteDraftId,
        paymentType: PaymentType.QUOTE,
      },
      select: {
        id: true,
      },
    });

    if (existing) {
      return existing;
    }

    return this.prisma.payment.create({
      data: {
        tenantId,
        quoteDraftId,
        paymentType: PaymentType.QUOTE,
        amount,
        status: 'PENDING',
      },
      select: {
        id: true,
      },
    });
  }

  async processApprovedNotificationJob(payload: QuoteNotifyApprovedJobPayload) {
    const quote = await this.prisma.quoteDraft.findFirst({
      where: { id: payload.quoteId, tenantId: payload.tenantId },
      include: {
        client: {
          select: {
            name: true,
            phone: true,
          },
        },
        items: {
          select: {
            description: true,
            quantity: true,
            lineTotal: true,
            service: {
              select: { name: true },
            },
          },
        },
      },
    });

    if (!quote) {
      return { skipped: true, reason: 'quote_not_found' };
    }

    await this.notifyClientQuoteApproved(
      payload.tenantId,
      quote,
      payload.clientMessage,
    );

    return { delivered: true };
  }

  async scheduleApprovedDraft(
    tenantId: string,
    quoteId: string,
    dto: ScheduleQuoteDraftDto,
  ) {
    const appointmentRollout = this.resolveAsyncRolloutDecision(
      quoteId,
      'QUOTE_ASYNC_APPOINTMENT_ENABLED',
      'QUOTE_ASYNC_APPOINTMENT_CANARY_PERCENT',
    );

    if (appointmentRollout.enabled) {
      const job = await this.quoteAppointmentQueue.add(
        QUOTE_APPOINTMENT_SCHEDULE_JOB,
        {
          tenantId,
          quoteId,
          dto,
        },
        {
          attempts: 2,
          removeOnComplete: 200,
          removeOnFail: 500,
          backoff: {
            type: 'exponential',
            delay: 4000,
          },
        },
      );

      this.logger.log(
        `[quote][appointment][queue] tenant=${tenantId} quote=${quoteId} jobId=${String(job.id)} mode=${appointmentRollout.mode} canary=${appointmentRollout.canaryPercent}% bucket=${appointmentRollout.bucket}`,
      );

      return {
        queued: true,
        queue: QUOTE_APPOINTMENT_QUEUE,
        jobId: job.id,
        quoteId,
        rollout: appointmentRollout,
      };
    }

    this.logger.log(
      `[quote][appointment][sync] tenant=${tenantId} quote=${quoteId} reason=${appointmentRollout.reason}`,
    );

    return this.scheduleApprovedDraftSync(tenantId, quoteId, dto);
  }

  async processScheduleDraftJob(payload: QuoteScheduleDraftJobPayload) {
    return this.scheduleApprovedDraftSync(
      payload.tenantId,
      payload.quoteId,
      payload.dto,
    );
  }

  async processScheduledNotificationJob(
    payload: QuoteNotifyScheduledJobPayload,
  ) {
    const quote = await this.prisma.quoteDraft.findFirst({
      where: { id: payload.quoteId, tenantId: payload.tenantId },
      include: {
        client: {
          select: {
            name: true,
            phone: true,
          },
        },
        items: {
          select: {
            description: true,
            quantity: true,
            lineTotal: true,
            service: {
              select: { name: true },
            },
          },
        },
      },
    });

    if (!quote) {
      return { skipped: true, reason: 'quote_not_found' };
    }

    await this.notifyClientQuoteScheduled(
      payload.tenantId,
      quote,
      payload.startAt,
    );

    return { delivered: true };
  }

  private async scheduleApprovedDraftSync(
    tenantId: string,
    quoteId: string,
    dto: ScheduleQuoteDraftDto,
  ) {
    const quote = await this.prisma.quoteDraft.findFirst({
      where: { id: quoteId, tenantId },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            phone: true,
          },
        },
        items: {
          select: {
            description: true,
            quantity: true,
            lineTotal: true,
            serviceId: true,
            service: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    if (!quote) {
      throw new NotFoundException('Pré-orçamento não encontrado');
    }

    if (
      quote.status === QuoteStatus.CONVERTED_TO_APPOINTMENT &&
      quote.convertedAppointmentId
    ) {
      const existingAppointment = await this.appointmentService.findOne(
        tenantId,
        quote.convertedAppointmentId,
      );

      return {
        appointment: existingAppointment,
        quote: await this.findDraftById(tenantId, quoteId),
        alreadyConverted: true,
      };
    }

    if (quote.status !== QuoteStatus.APPROVED) {
      throw new BadRequestException(
        'Apenas pré-orçamentos aprovados podem ser convertidos em agendamento',
      );
    }

    const scheduleServiceIds =
      dto.serviceIds && dto.serviceIds.length > 0
        ? dto.serviceIds
        : quote.items
            .map((item) => item.serviceId)
            .filter((serviceId): serviceId is string => !!serviceId);

    if (scheduleServiceIds.length === 0) {
      throw new BadRequestException(
        'Não há serviço vinculado para converter em agendamento',
      );
    }

    const createAppointmentDto: CreateAppointmentDto = {
      clientId: quote.clientId,
      startAt: dto.startAt,
      serviceIds: scheduleServiceIds,
      channel: 'QUOTE_APPROVAL',
      notes: dto.notes || `Agendamento convertido do pré-orçamento ${quote.id}`,
      attendeeName: dto.attendeeName,
      attendeePhone: dto.attendeePhone,
    };

    if (dto.professionalId) {
      createAppointmentDto.professionalId = dto.professionalId;
    }

    const appointment = await this.appointmentService.create(
      tenantId,
      createAppointmentDto,
    );

    await this.prisma.quoteDraft.update({
      where: { id: quote.id },
      data: {
        status: QuoteStatus.CONVERTED_TO_APPOINTMENT,
        convertedAppointmentId: appointment.id,
      },
    });

    if (dto.notifyClient !== false) {
      const notifyRollout = this.resolveAsyncRolloutDecision(
        quote.id,
        'QUOTE_ASYNC_NOTIFY_ENABLED',
        'QUOTE_ASYNC_NOTIFY_CANARY_PERCENT',
      );

      if (notifyRollout.enabled) {
        await this.quoteNotifyQueue.add(
          QUOTE_NOTIFY_SCHEDULED_JOB,
          {
            tenantId,
            quoteId: quote.id,
            startAt: dto.startAt,
          },
          {
            attempts: 5,
            removeOnComplete: 300,
            removeOnFail: 500,
            backoff: {
              type: 'exponential',
              delay: 3000,
            },
          },
        );

        this.logger.log(
          `[quote][notify][queue][scheduled] tenant=${tenantId} quote=${quote.id} mode=${notifyRollout.mode} canary=${notifyRollout.canaryPercent}% bucket=${notifyRollout.bucket}`,
        );
      } else {
        this.logger.log(
          `[quote][notify][sync][scheduled] tenant=${tenantId} quote=${quote.id} reason=${notifyRollout.reason}`,
        );
        await this.notifyClientQuoteScheduled(tenantId, quote, dto.startAt);
      }
    }

    return {
      appointment,
      quote: await this.findDraftById(tenantId, quoteId),
      alreadyConverted: false,
    };
  }

  async getRolloutStatus(tenantId: string) {
    const [pdfCounts, notifyCounts, appointmentCounts] = await Promise.all([
      this.getQueueJobCounts(this.quotePdfQueue),
      this.getQueueJobCounts(this.quoteNotifyQueue),
      this.getQueueJobCounts(this.quoteAppointmentQueue),
    ]);

    return {
      tenantId,
      timestamp: new Date().toISOString(),
      rollout: {
        pdf: this.describeRolloutConfig(
          'QUOTE_ASYNC_PDF_ENABLED',
          'QUOTE_ASYNC_PDF_CANARY_PERCENT',
        ),
        notify: this.describeRolloutConfig(
          'QUOTE_ASYNC_NOTIFY_ENABLED',
          'QUOTE_ASYNC_NOTIFY_CANARY_PERCENT',
        ),
        appointment: this.describeRolloutConfig(
          'QUOTE_ASYNC_APPOINTMENT_ENABLED',
          'QUOTE_ASYNC_APPOINTMENT_CANARY_PERCENT',
        ),
      },
      queues: {
        [QUOTE_PDF_QUEUE]: pdfCounts,
        [QUOTE_NOTIFY_QUEUE]: notifyCounts,
        [QUOTE_APPOINTMENT_QUEUE]: appointmentCounts,
      },
    };
  }

  private describeRolloutConfig(fullFlagEnv: string, canaryPercentEnv: string) {
    const fullEnabled = this.parseBooleanEnv(process.env[fullFlagEnv]);
    const canaryPercent = this.parseCanaryPercent(
      process.env[canaryPercentEnv],
    );

    return {
      fullEnabled,
      canaryPercent,
      mode: fullEnabled ? 'full' : canaryPercent > 0 ? 'canary' : 'off',
      fullFlagEnv,
      canaryPercentEnv,
    };
  }

  private resolveAsyncRolloutDecision(
    seed: string,
    fullFlagEnv: string,
    canaryPercentEnv: string,
  ): AsyncRolloutDecision {
    const fullEnabled = this.parseBooleanEnv(process.env[fullFlagEnv]);
    if (fullEnabled) {
      return {
        enabled: true,
        mode: 'async_full',
        canaryPercent: 100,
        bucket: 0,
        reason: `${fullFlagEnv}=true`,
      };
    }

    const canaryPercent = this.parseCanaryPercent(
      process.env[canaryPercentEnv],
    );
    if (canaryPercent <= 0) {
      return {
        enabled: false,
        mode: 'sync',
        canaryPercent: 0,
        bucket: -1,
        reason: `${canaryPercentEnv}=0`,
      };
    }

    if (canaryPercent >= 100) {
      return {
        enabled: true,
        mode: 'async_canary',
        canaryPercent,
        bucket: 0,
        reason: `${canaryPercentEnv}>=100`,
      };
    }

    const bucket = this.computeDeterministicBucket(seed);
    const enabled = bucket < canaryPercent;

    return {
      enabled,
      mode: enabled ? 'async_canary' : 'sync',
      canaryPercent,
      bucket,
      reason: enabled
        ? `bucket ${bucket} < canary ${canaryPercent}`
        : `bucket ${bucket} >= canary ${canaryPercent}`,
    };
  }

  private parseBooleanEnv(value: unknown): boolean {
    const normalized = String(value || '')
      .trim()
      .toLowerCase();

    return (
      normalized === 'true' ||
      normalized === '1' ||
      normalized === 'yes' ||
      normalized === 'on'
    );
  }

  private parseCanaryPercent(value: unknown): number {
    const parsed = Number(value ?? 0);
    if (!Number.isFinite(parsed)) {
      return 0;
    }

    return Math.max(0, Math.min(100, Math.round(parsed)));
  }

  private computeDeterministicBucket(seed: string): number {
    const source = String(seed || 'quote-rollout-seed');
    let hash = 0;
    for (let i = 0; i < source.length; i += 1) {
      hash = (hash * 31 + source.charCodeAt(i)) >>> 0;
    }

    return hash % 100;
  }

  private async getQueueJobCounts(queue: Queue<any>) {
    const counts = await queue.getJobCounts(
      'waiting',
      'active',
      'delayed',
      'completed',
      'failed',
      'paused',
    );

    return {
      waiting: counts.waiting || 0,
      active: counts.active || 0,
      delayed: counts.delayed || 0,
      completed: counts.completed || 0,
      failed: counts.failed || 0,
      paused: counts.paused || 0,
    };
  }

  private async resumeQuoteConversationAfterCustomerApproval(params: {
    tenantId: string;
    quoteDraftId: string;
    conversationId: string | null;
    fallbackClientPhone: string | null;
  }): Promise<void> {
    try {
      const fallbackPhone = String(params.fallbackClientPhone || '').trim();

      let conversation = params.conversationId
        ? await this.prisma.conversation.findFirst({
            where: {
              id: params.conversationId,
              tenantId: params.tenantId,
            },
            select: {
              id: true,
              clientPhone: true,
              status: true,
            },
          })
        : null;

      if (!conversation && fallbackPhone) {
        conversation = await this.prisma.conversation.findFirst({
          where: {
            tenantId: params.tenantId,
            clientPhone: fallbackPhone,
          },
          select: {
            id: true,
            clientPhone: true,
            status: true,
          },
          orderBy: { updatedAt: 'desc' },
        });
      }

      if (
        conversation?.status === 'HUMAN' ||
        conversation?.status === 'CLOSED' ||
        conversation?.status === 'ABANDONED' ||
        conversation?.status === 'OPT_OUT'
      ) {
        this.logger.log(
          `[QuoteResume] Conversa ${conversation.id} em status ${conversation.status}; auto-resume ignorado.`,
        );
        return;
      }

      const clientPhone = String(
        conversation?.clientPhone || fallbackPhone,
      ).trim();
      if (!clientPhone) {
        return;
      }

      const quoteState = await this.prisma.quoteConversationState.findFirst({
        where: {
          tenantId: params.tenantId,
          OR: [
            { quoteDraftId: params.quoteDraftId },
            params.conversationId
              ? { conversationId: params.conversationId }
              : { id: '__no-op__' },
          ],
        },
        orderBy: { updatedAt: 'desc' },
        select: {
          templateId: true,
        },
      });

      const resumeResult =
        await this.mastraOrchestrator.resumeQuoteWorkflowAfterApproval({
          tenantId: params.tenantId,
          clientPhone,
          preferredTemplateId: quoteState?.templateId || undefined,
        });

      const resumeMessage = String(resumeResult.resumeMessage || '').trim();
      if (!resumeMessage) {
        return;
      }

      await this.whatsappService.sendText(
        clientPhone,
        resumeMessage,
        params.tenantId,
        conversation?.id || params.conversationId || undefined,
      );
    } catch (error: any) {
      this.logger.warn(
        `[QuoteResume] Falha ao retomar fluxo após aprovação do cliente: ${error?.message || 'erro desconhecido'}`,
      );
    }
  }

  private async notifyClientQuoteApproved(
    tenantId: string,
    quote: {
      client?: { phone?: string | null; name?: string | null };
      conversationId?: string | null;
      items?: Array<{
        description?: string | null;
        quantity?: number | null;
        lineTotal?: unknown;
        service?: { name?: string | null } | null;
      }>;
      subtotal?: unknown;
      displacementFee?: unknown;
      discountTotal?: unknown;
      totalAmount?: unknown;
      currency?: string | null;
    },
    customMessage?: string,
  ) {
    const phone = String(quote.client?.phone || '').trim();
    if (!phone) {
      return;
    }

    const clientName = String(quote.client?.name || '').trim();
    const greetingName = clientName ? ` ${clientName}` : '';
    const composition = this.buildPriceCompositionText(quote);

    const baseMessage =
      `Olá${greetingName}! ✅\n\n` +
      'Seu pré-orçamento foi aprovado.\n\n' +
      `${composition}\n\n` +
      'Nossa equipe vai confirmar os próximos passos do agendamento com você.';
    const finalMessage = customMessage
      ? `${baseMessage}\n\n📝 Mensagem da equipe:\n${customMessage}`
      : baseMessage;

    try {
      await this.whatsappService.sendText(
        phone,
        finalMessage,
        tenantId,
        quote.conversationId ?? undefined,
      );
    } catch {
      // A aprovação não deve falhar por indisponibilidade do WhatsApp.
    }
  }

  private async notifyClientQuoteScheduled(
    tenantId: string,
    quote: {
      client?: { phone?: string | null; name?: string | null };
      conversationId?: string | null;
      items?: Array<{
        description?: string | null;
        quantity?: number | null;
        lineTotal?: unknown;
        service?: { name?: string | null } | null;
      }>;
      subtotal?: unknown;
      displacementFee?: unknown;
      discountTotal?: unknown;
      totalAmount?: unknown;
      currency?: string | null;
    },
    startAt: string,
  ) {
    const phone = String(quote.client?.phone || '').trim();
    if (!phone) {
      return;
    }

    const clientName = String(quote.client?.name || '').trim();
    const greetingName = clientName ? ` ${clientName}` : '';
    const scheduledAt = new Date(startAt).toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const composition = this.buildPriceCompositionText(quote);

    const message =
      `Olá${greetingName}! 📅\n\n` +
      `Seu atendimento foi agendado para ${scheduledAt}.\n\n` +
      `${composition}\n\n` +
      'Se precisar ajustar algo, é só responder esta mensagem.';

    try {
      await this.whatsappService.sendText(
        phone,
        message,
        tenantId,
        quote.conversationId ?? undefined,
      );
    } catch {
      // O agendamento já foi concluído, então não propagamos erro de notificação.
    }
  }

  private buildQuotePdfReadyMessage(
    quote: {
      client?: { name?: string | null };
      items?: Array<{
        description?: string | null;
        quantity?: number | null;
        lineTotal?: unknown;
        service?: { name?: string | null } | null;
      }>;
      subtotal?: unknown;
      displacementFee?: unknown;
      discountTotal?: unknown;
      totalAmount?: unknown;
      currency?: string | null;
    },
    publicUrl: string,
  ): string {
    const clientName = String(quote.client?.name || '').trim();
    const greetingName = clientName ? ` ${clientName}` : '';
    const composition = this.buildPriceCompositionText(quote);

    return [
      `Olá${greetingName}! 📄`,
      '',
      'Seu pré-orçamento em PDF está pronto.',
      '',
      composition,
      '',
      `🔗 Acesse aqui: ${publicUrl}`,
    ].join('\n');
  }

  private buildPriceCompositionText(quote: {
    items?: Array<{
      description?: string | null;
      quantity?: number | null;
      lineTotal?: unknown;
      service?: { name?: string | null } | null;
    }>;
    subtotal?: unknown;
    displacementFee?: unknown;
    discountTotal?: unknown;
    totalAmount?: unknown;
    currency?: string | null;
  }): string {
    const currency = String(quote.currency || 'BRL');
    const lines: string[] = ['💰 *Composição de preço*'];

    const draftItems = Array.isArray(quote.items) ? quote.items : [];
    const itemLines = draftItems
      .map((item) => {
        const quantity = Math.max(1, Number(item.quantity || 1));
        const lineTotal = this.normalizeMoney(Number(item.lineTotal ?? 0));

        const label =
          String(item.description || '').trim() ||
          String(item.service?.name || '').trim() ||
          'Item do orçamento';

        if (!lineTotal) {
          return `• ${label} (${quantity}x): valor a definir`;
        }

        return `• ${label} (${quantity}x): ${this.formatMoney(lineTotal, currency)}`;
      })
      .filter((entry): entry is string => !!entry);

    const maxVisibleItems = 5;
    const visibleItems = itemLines.slice(0, maxVisibleItems);
    lines.push(...visibleItems);

    if (itemLines.length > visibleItems.length) {
      lines.push(
        `• +${itemLines.length - visibleItems.length} item(ns) no detalhamento`,
      );
    }

    const subtotal = this.normalizeMoney(Number(quote.subtotal ?? 0));
    const displacementFee = this.normalizeMoney(
      Number(quote.displacementFee ?? 0),
    );
    const discountTotal = this.normalizeMoney(Number(quote.discountTotal ?? 0));
    const totalAmount = this.normalizeMoney(Number(quote.totalAmount ?? 0));

    lines.push(`Subtotal: ${this.formatMoney(subtotal, currency)}`);

    if (displacementFee > 0) {
      lines.push(
        `Taxa de deslocamento: ${this.formatMoney(displacementFee, currency)}`,
      );
    }

    if (discountTotal > 0) {
      lines.push(`Descontos: - ${this.formatMoney(discountTotal, currency)}`);
    }

    lines.push(`*Total:* ${this.formatMoney(totalAmount, currency)}`);

    return lines.join('\n');
  }

  private formatMoney(value: number, currency = 'BRL'): string {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(this.normalizeMoney(value));
  }

  private async findFlowTemplateById(tenantId: string, templateId: string) {
    const template = await this.prisma.quoteFlowTemplate.findFirst({
      where: { id: templateId, tenantId },
      include: {
        phases: {
          orderBy: { order: 'asc' },
        },
        steps: {
          orderBy: { order: 'asc' },
          include: {
            phase: {
              select: {
                key: true,
              },
            },
            options: {
              orderBy: { order: 'asc' },
            },
          },
        },
        fields: {
          orderBy: { order: 'asc' },
          include: {
            dependencies: {
              orderBy: { createdAt: 'asc' },
            },
          },
        },
      },
    });

    if (!template) {
      throw new NotFoundException('Template de fluxo não encontrado');
    }

    return this.hydrateFlowTemplateGraph(template);
  }

  private extractServiceVariantIdsFromTemplate(
    dto: CreateQuoteFlowTemplateDto,
  ): string[] {
    const ids = new Set<string>();

    for (const step of dto.steps || []) {
      for (const option of step.options || []) {
        const variantId = option.serviceVariantId?.trim();
        if (variantId) {
          ids.add(variantId);
        }
      }
    }

    return Array.from(ids);
  }

  private async assertServiceVariantsBelongToTenant(
    tenantId: string,
    serviceVariantIds: string[],
  ) {
    if (serviceVariantIds.length === 0) {
      return;
    }

    const variants = await this.prisma.serviceVariant.findMany({
      where: {
        tenantId,
        id: { in: serviceVariantIds },
      },
      select: { id: true },
    });

    if (variants.length !== serviceVariantIds.length) {
      throw new BadRequestException(
        'Uma ou mais variantes informadas não pertencem ao tenant atual.',
      );
    }
  }

  private assertValidFlowTemplateDefinition(dto: CreateQuoteFlowTemplateDto) {
    const steps = [...(dto.steps || [])];
    if (steps.length === 0) {
      throw new BadRequestException(
        'Template de fluxo precisa ter ao menos uma etapa.',
      );
    }

    const normalizedPhases = this.buildNormalizedTemplatePhases(dto, steps);
    const phaseKeySet = new Set(normalizedPhases.map((phase) => phase.key));

    const keySet = new Set<string>();
    for (let stepIndex = 0; stepIndex < steps.length; stepIndex++) {
      const step = steps[stepIndex];
      const key = String(step.key || '').trim();
      if (!key) {
        throw new BadRequestException('Todas as etapas precisam de uma key.');
      }

      if (keySet.has(key)) {
        throw new BadRequestException(
          `Key de etapa duplicada no template: ${key}`,
        );
      }

      keySet.add(key);

      const phaseKey = String(
        step.phaseKey || this.inferDefaultPhaseKeyFromStep(step, stepIndex),
      ).trim();
      if (!phaseKeySet.has(phaseKey)) {
        throw new BadRequestException(
          `Etapa "${key}" referencia phaseKey inexistente: "${phaseKey}".`,
        );
      }
    }

    const entryStepKey = String(dto.entryStepKey || '').trim();
    if (entryStepKey && !keySet.has(entryStepKey)) {
      throw new BadRequestException(
        `entryStepKey invalido: etapa "${entryStepKey}" nao existe no template.`,
      );
    }

    const entryPhaseKey = String(dto.entryPhaseKey || '').trim();
    if (entryPhaseKey && !phaseKeySet.has(entryPhaseKey)) {
      throw new BadRequestException(
        `entryPhaseKey invalido: fase "${entryPhaseKey}" nao existe no template.`,
      );
    }

    for (const step of steps) {
      const transitions = this.buildNormalizedStepTransitions(step);
      this.assertTransitionTargetsExist(step.key, transitions, keySet);
    }

    const normalizedFields = this.buildNormalizedTemplateFields(dto, steps);
    if (normalizedFields.length === 0) {
      throw new BadRequestException(
        'Template de fluxo precisa ter ao menos um campo de coleta.',
      );
    }

    const fieldKeySet = new Set(normalizedFields.map((field) => field.key));
    for (const field of normalizedFields) {
      const sourceStepKey = String(field.sourceStepKey || '').trim();
      if (sourceStepKey && !keySet.has(sourceStepKey)) {
        throw new BadRequestException(
          `Campo "${field.key}" referencia sourceStepKey inexistente: "${sourceStepKey}".`,
        );
      }

      for (const dependency of field.dependencies) {
        if (!fieldKeySet.has(dependency.dependsOnFieldKey)) {
          throw new BadRequestException(
            `Campo "${field.key}" depende de campo inexistente: "${dependency.dependsOnFieldKey}".`,
          );
        }
      }
    }
  }

  private assertTransitionTargetsExist(
    sourceStepKey: string,
    transitions: QuoteFlowStepTransition[],
    validStepKeys: Set<string>,
  ) {
    for (const transition of transitions) {
      if (!validStepKeys.has(transition.targetStepKey)) {
        throw new BadRequestException(
          `Transicao invalida em "${sourceStepKey}": destino "${transition.targetStepKey}" nao existe.`,
        );
      }
    }
  }

  private buildNormalizedTemplateFields(
    dto: CreateQuoteFlowTemplateDto,
    steps: Array<{
      key: string;
      title: string;
      answerType?: QuoteAnswerType;
      isRequired?: boolean;
      order?: number;
      config?: Record<string, unknown>;
    }>,
  ): QuoteTemplateFieldInput[] {
    const providedFields = Array.isArray(dto.fields) ? dto.fields : [];
    if (providedFields.length > 0) {
      const normalized = providedFields.map((field, index) => ({
        key: String(field.key || '').trim(),
        label: String(field.label || '').trim(),
        answerType: (field.answerType || 'TEXT') as QuoteAnswerType,
        isRequired: field.isRequired ?? true,
        order: field.order ?? index,
        sourceStepKey: String(field.sourceStepKey || '').trim() || undefined,
        config: field.config,
        dependencies: (field.dependencies || []).map((dependency) => ({
          dependsOnFieldKey: String(dependency.dependsOnFieldKey || '').trim(),
          conditionType: this.normalizeFieldDependencyConditionType(
            dependency.conditionType,
          ),
          expectedValue:
            String(dependency.expectedValue || '').trim() || undefined,
        })),
      }));

      this.assertValidNormalizedTemplateFields(normalized);
      return normalized.sort((a, b) => a.order - b.order);
    }

    const fromSteps: QuoteTemplateFieldInput[] = steps.map((step, index) => ({
      key: String(step.key || '').trim(),
      label: String(step.title || step.key || '').trim(),
      answerType: (step.answerType || 'TEXT') as QuoteAnswerType,
      isRequired: step.isRequired ?? true,
      order: step.order ?? index,
      sourceStepKey: String(step.key || '').trim(),
      config: this.toJsonObject(step.config),
      dependencies: [],
    }));

    this.assertValidNormalizedTemplateFields(fromSteps);
    return fromSteps.sort((a, b) => a.order - b.order);
  }

  private assertValidNormalizedTemplateFields(
    fields: QuoteTemplateFieldInput[],
  ) {
    const keySet = new Set<string>();
    for (const field of fields) {
      if (!field.key) {
        throw new BadRequestException('Campos do fluxo precisam de key.');
      }

      if (!field.label) {
        throw new BadRequestException(`Campo "${field.key}" precisa de label.`);
      }

      if (keySet.has(field.key)) {
        throw new BadRequestException(
          `Key de campo duplicada no template: ${field.key}`,
        );
      }

      keySet.add(field.key);

      for (const dependency of field.dependencies) {
        if (!dependency.dependsOnFieldKey) {
          throw new BadRequestException(
            `Campo "${field.key}" possui dependencia sem dependsOnFieldKey.`,
          );
        }
      }
    }
  }

  private buildNormalizedTemplatePhases(
    dto: CreateQuoteFlowTemplateDto,
    steps: Array<{
      key: string;
      title: string;
      question: string;
      answerType?: QuoteAnswerType;
      order?: number;
      phaseKey?: string;
      transitions?: Array<{
        targetStepKey: string;
        conditionType?: QuoteFlowTransitionConditionType;
        expectedValue?: string;
        priority?: number;
      }>;
      options?: Array<{
        value: string;
        order?: number;
        nextStepKey?: string;
        metadata?: Record<string, unknown>;
      }>;
    }>,
  ): QuoteTemplatePhaseInput[] {
    if (Array.isArray(dto.phases) && dto.phases.length > 0) {
      const normalized = dto.phases.map((phase, index) => ({
        key: String(phase.key || '').trim(),
        name: String(phase.name || '').trim(),
        purposePrompt: String(phase.purposePrompt || '').trim() || undefined,
        order: phase.order ?? index,
        allowReturn: phase.allowReturn ?? false,
        availableTools: this.sanitizeStringArray(phase.availableTools),
        exitConditions: this.toJsonObject(phase.exitConditions),
      }));

      const keySet = new Set<string>();
      for (const phase of normalized) {
        if (!phase.key) {
          throw new BadRequestException('Todas as fases precisam de key.');
        }
        if (!phase.name) {
          throw new BadRequestException(
            `A fase "${phase.key}" precisa de nome.`,
          );
        }
        if (keySet.has(phase.key)) {
          throw new BadRequestException(
            `Key de fase duplicada no template: ${phase.key}`,
          );
        }
        keySet.add(phase.key);
      }

      return normalized.sort((a, b) => a.order - b.order);
    }

    const fallbackMap = new Map<string, QuoteTemplatePhaseInput>();
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index];
      const phaseKey = String(
        step.phaseKey || this.inferDefaultPhaseKeyFromStep(step, index),
      ).trim();
      if (!fallbackMap.has(phaseKey)) {
        const phase = this.buildDefaultPhaseByKey(phaseKey);
        fallbackMap.set(phaseKey, phase);
      }
    }

    return Array.from(fallbackMap.values()).sort((a, b) => a.order - b.order);
  }

  private buildDefaultPhaseByKey(phaseKey: string): QuoteTemplatePhaseInput {
    if (phaseKey === 'gathering') {
      return {
        key: 'gathering',
        name: 'Coleta de dados',
        purposePrompt:
          'Coletar dados essenciais para iniciar o atendimento do cliente.',
        order: 1,
        allowReturn: true,
        availableTools: [],
      };
    }

    if (phaseKey === 'qualifying') {
      return {
        key: 'qualifying',
        name: 'Triagem',
        purposePrompt:
          'Qualificar a necessidade do cliente com perguntas direcionadas.',
        order: 2,
        allowReturn: true,
        availableTools: [],
      };
    }

    if (phaseKey === 'presenting') {
      return {
        key: 'presenting',
        name: 'Apresentacao',
        purposePrompt:
          'Apresentar as melhores opcoes de servico para o cliente.',
        order: 3,
        allowReturn: true,
        availableTools: [],
      };
    }

    return {
      key: 'booking',
      name: 'Conclusao',
      purposePrompt: 'Finalizar o atendimento com disponibilidade e pagamento.',
      order: 4,
      allowReturn: false,
      availableTools: [],
    };
  }

  private inferDefaultPhaseKeyFromStep(
    step: {
      answerType?: QuoteAnswerType;
      key?: string;
      title?: string;
      question?: string;
      order?: number;
    },
    stepIndex: number,
  ): string {
    const normalized = this.normalizeForComparison(
      `${step.key || ''} ${step.title || ''} ${step.question || ''}`,
    );

    if (
      /nome|cpf|documento|contato|telefone|endereco|bairro|cidade/.test(
        normalized,
      )
    ) {
      return 'gathering';
    }

    if (/triagem|sintoma|urgencia|problema|contexto/.test(normalized)) {
      return 'qualifying';
    }

    if (/servico|categoria|profissional|preferencia|opcao/.test(normalized)) {
      return 'presenting';
    }

    if (
      /horario|agenda|data|pagamento|confirmacao|finalizar/.test(normalized)
    ) {
      return 'booking';
    }

    if ((step.order ?? stepIndex) <= 1) {
      return 'gathering';
    }

    if ((step.order ?? stepIndex) <= 3) {
      return 'qualifying';
    }

    if ((step.order ?? stepIndex) <= 6) {
      return 'presenting';
    }

    return 'booking';
  }

  private normalizeExecutionMode(
    executionMode: unknown,
  ): PrismaWorkflowExecutionMode {
    const normalized = String(executionMode || '')
      .trim()
      .toUpperCase();

    if (normalized === 'DETERMINISTIC') {
      return PrismaWorkflowExecutionMode.DETERMINISTIC;
    }
    if (normalized === 'LLM') {
      return PrismaWorkflowExecutionMode.LLM;
    }

    return PrismaWorkflowExecutionMode.HYBRID;
  }

  private sanitizeStringArray(values: unknown): string[] {
    if (!Array.isArray(values)) {
      return [];
    }

    return Array.from(
      new Set(
        values
          .map((value) => String(value || '').trim())
          .filter((value) => value.length > 0),
      ),
    );
  }

  private normalizeFieldDependencyConditionType(
    conditionType: unknown,
  ): QuoteFieldDependencyConditionType {
    const normalized = String(conditionType || '')
      .trim()
      .toUpperCase();
    if (normalized === 'FIELD_EQUALS') {
      return 'FIELD_EQUALS';
    }
    if (normalized === 'FIELD_NOT_EQUALS') {
      return 'FIELD_NOT_EQUALS';
    }
    if (normalized === 'FIELD_EMPTY') {
      return 'FIELD_EMPTY';
    }
    return 'FIELD_FILLED';
  }

  private mergeStepConfigWithTransitions(
    config: Record<string, unknown> | undefined,
    transitions: QuoteFlowStepTransition[],
  ): Record<string, unknown> | undefined {
    const baseConfig = this.toJsonObject(config);
    if (transitions.length === 0) {
      return Object.keys(baseConfig).length > 0 ? baseConfig : undefined;
    }

    const graphConfig = this.toJsonObject(baseConfig.graph);
    const alwaysTransition = transitions.find(
      (transition) => transition.conditionType === 'ALWAYS',
    );

    return {
      ...baseConfig,
      ...(alwaysTransition && !baseConfig.nextStepKey
        ? { nextStepKey: alwaysTransition.targetStepKey }
        : {}),
      graph: {
        ...graphConfig,
        transitions: transitions.map((transition) => ({
          targetStepKey: transition.targetStepKey,
          conditionType: transition.conditionType,
          expectedValue: transition.expectedValue,
          priority: transition.priority,
        })),
      },
    };
  }

  private mergeOptionMetadata(
    metadata: Record<string, unknown> | undefined,
    nextStepKey: string | undefined,
  ): Record<string, unknown> | undefined {
    const merged = this.toJsonObject(metadata);
    const normalizedNextStepKey = String(nextStepKey || '').trim();

    if (normalizedNextStepKey) {
      merged.nextStepKey = normalizedNextStepKey;
    }

    return Object.keys(merged).length > 0 ? merged : undefined;
  }

  private buildNormalizedStepTransitions(step: {
    key: string;
    config?: Record<string, unknown>;
    transitions?: Array<{
      targetStepKey: string;
      conditionType?: QuoteFlowTransitionConditionType;
      expectedValue?: string;
      priority?: number;
    }>;
    options?: Array<{
      value: string;
      order?: number;
      nextStepKey?: string;
      metadata?: Record<string, unknown>;
    }>;
  }): QuoteFlowStepTransition[] {
    const transitions: QuoteFlowStepTransition[] = [];

    const pushTransition = (
      transitionInput: Partial<QuoteFlowStepTransition>,
      fallbackPriority: number,
    ) => {
      const targetStepKey = String(transitionInput.targetStepKey || '').trim();
      if (!targetStepKey) {
        return;
      }

      const conditionType = this.normalizeTransitionConditionType(
        transitionInput.conditionType,
      );
      const expectedValue = String(transitionInput.expectedValue || '').trim();
      const priorityValue = Number(transitionInput.priority);

      transitions.push({
        targetStepKey,
        conditionType,
        ...(expectedValue ? { expectedValue } : {}),
        priority: Number.isFinite(priorityValue)
          ? Math.max(0, Math.floor(priorityValue))
          : fallbackPriority,
      });
    };

    for (let index = 0; index < (step.transitions || []).length; index++) {
      const transition = step.transitions?.[index];
      if (!transition) {
        continue;
      }

      pushTransition(transition, index);
    }

    const config = this.toJsonObject(step.config);
    const graph = this.toJsonObject(config.graph);
    const rawConfigTransitions = Array.isArray(graph.transitions)
      ? graph.transitions
      : Array.isArray(config.transitions)
        ? config.transitions
        : [];

    for (let index = 0; index < rawConfigTransitions.length; index++) {
      const rawTransition = rawConfigTransitions[index];
      if (!rawTransition || typeof rawTransition !== 'object') {
        continue;
      }

      const transition = rawTransition as Record<string, unknown>;
      pushTransition(
        {
          targetStepKey:
            typeof transition.targetStepKey === 'string'
              ? transition.targetStepKey
              : typeof transition.nextStepKey === 'string'
                ? transition.nextStepKey
                : '',
          conditionType: this.normalizeTransitionConditionType(
            transition.conditionType,
          ),
          expectedValue:
            typeof transition.expectedValue === 'string'
              ? transition.expectedValue
              : undefined,
          priority:
            typeof transition.priority === 'number'
              ? transition.priority
              : undefined,
        },
        1000 + index,
      );
    }

    for (let index = 0; index < (step.options || []).length; index++) {
      const option = step.options?.[index];
      if (!option) {
        continue;
      }

      const optionMetadata = this.toJsonObject(option.metadata);
      const optionNextStepKey = String(
        option.nextStepKey || optionMetadata.nextStepKey || '',
      ).trim();

      if (!optionNextStepKey) {
        continue;
      }

      pushTransition(
        {
          targetStepKey: optionNextStepKey,
          conditionType: 'OPTION_VALUE',
          expectedValue: option.value,
          priority: option.order,
        },
        2000 + index,
      );
    }

    const legacyNextStepKey = String(config.nextStepKey || '').trim();
    if (legacyNextStepKey) {
      pushTransition(
        {
          targetStepKey: legacyNextStepKey,
          conditionType: 'ALWAYS',
          priority: Number.MAX_SAFE_INTEGER,
        },
        Number.MAX_SAFE_INTEGER,
      );
    }

    const deduped = new Map<string, QuoteFlowStepTransition>();
    for (const transition of transitions) {
      const dedupeKey = [
        transition.targetStepKey,
        transition.conditionType,
        transition.expectedValue || '',
      ].join('|');

      const existing = deduped.get(dedupeKey);
      if (!existing || transition.priority < existing.priority) {
        deduped.set(dedupeKey, transition);
      }
    }

    return Array.from(deduped.values()).sort((a, b) => a.priority - b.priority);
  }

  private resolveStepTransitions(step: {
    config?: Prisma.JsonValue;
    options?: Array<{
      value: string;
      order: number;
      metadata?: Prisma.JsonValue;
    }>;
  }): QuoteFlowStepTransition[] {
    return this.buildNormalizedStepTransitions({
      key: 'runtime_step',
      config: this.toJsonObject(step.config),
      options: (step.options || []).map((option) => ({
        value: String(option.value || ''),
        order: option.order,
        metadata: this.toJsonObject(option.metadata),
      })),
    });
  }

  private resolveNextQuoteStep(
    currentStep: {
      key: string;
      options?: Array<{
        value: string;
        label: string;
        metadata?: Prisma.JsonValue;
      }>;
      config?: Prisma.JsonValue;
    },
    answerValue: string,
    orderedSteps: Array<{ key: string; order: number }>,
  ) {
    const transitions = this.resolveStepTransitions(currentStep as any);

    for (const transition of transitions) {
      if (
        !this.matchesTransitionCondition(currentStep, transition, answerValue)
      ) {
        continue;
      }

      const target = orderedSteps.find(
        (step) => step.key === transition.targetStepKey,
      );
      if (target) {
        return target;
      }
    }

    const currentIndex = orderedSteps.findIndex(
      (step) => step.key === currentStep.key,
    );
    if (currentIndex < 0) {
      return null;
    }

    return orderedSteps[currentIndex + 1] || null;
  }

  private buildStepInfoMap(
    orderedSteps: FlowStepWithOptions[],
  ): Map<string, QuoteStepInfo> {
    return new Map(
      orderedSteps.map((step) => [
        step.key,
        {
          key: step.key,
          question: step.question,
          order: step.order,
          answerType: step.answerType,
          options: step.options.map((option) => ({
            label: option.label,
            value: option.value,
          })),
        },
      ]),
    );
  }

  private buildRuntimeWorkflowFields(
    templateFields: Array<{
      id: string;
      key: string;
      label: string;
      answerType: QuoteAnswerType;
      isRequired: boolean;
      order: number;
      sourceStepKey: string | null;
      config: Prisma.JsonValue;
      dependencies: Array<{
        dependsOnFieldKey: string;
        conditionType: PrismaQuoteFieldDependencyConditionType;
        expectedValue: string | null;
      }>;
    }>,
    orderedSteps: FlowStepWithOptions[],
  ): QuoteWorkflowField[] {
    if (templateFields.length > 0) {
      return templateFields
        .map((field) => ({
          id: field.id,
          key: field.key,
          label: field.label,
          answerType: field.answerType,
          isRequired: field.isRequired,
          order: field.order,
          sourceStepKey: field.sourceStepKey,
          config: this.toJsonObject(field.config),
          dependencies: (field.dependencies || []).map((dependency) => ({
            dependsOnFieldKey: dependency.dependsOnFieldKey,
            conditionType: dependency.conditionType,
            expectedValue: dependency.expectedValue || undefined,
          })),
        }))
        .sort((a, b) => a.order - b.order);
    }

    return orderedSteps.map((step, index) => ({
      key: step.key,
      label: step.title || step.key,
      answerType: step.answerType,
      isRequired: step.isRequired ?? true,
      order: Number.isFinite(step.order) ? step.order : index,
      sourceStepKey: step.key,
      config: this.toJsonObject(step.config),
      dependencies: [],
    }));
  }

  private resolveStepByField(
    field: QuoteWorkflowField,
    orderedSteps: FlowStepWithOptions[],
  ): FlowStepWithOptions | null {
    const sourceStepKey = String(field.sourceStepKey || '').trim();
    if (sourceStepKey) {
      const fromSource = orderedSteps.find(
        (step) => step.key === sourceStepKey,
      );
      if (fromSource) {
        return fromSource;
      }
    }

    const byKey = orderedSteps.find((step) => step.key === field.key);
    if (byKey) {
      return byKey;
    }

    return null;
  }

  private async persistConversationFieldValues(
    tenantId: string,
    conversationStateId: string,
    updates: Map<
      string,
      {
        fieldId?: string;
        rawValue: string;
        normalizedValue?: unknown;
        confidence?: number;
        isValid: boolean;
        validationError?: string;
      }
    >,
  ) {
    for (const [fieldKey, payload] of updates.entries()) {
      const confidence = Number(payload.confidence);
      await this.prisma.quoteConversationFieldValue.upsert({
        where: {
          conversationStateId_fieldKey: {
            conversationStateId,
            fieldKey,
          },
        },
        create: {
          tenantId,
          conversationStateId,
          fieldId: payload.fieldId,
          fieldKey,
          rawValue: payload.rawValue,
          normalizedValue: this.toJsonValue(payload.normalizedValue),
          confidence: Number.isFinite(confidence) ? confidence : undefined,
          source: QuoteFieldValueSource.USER_MESSAGE,
          isValid: payload.isValid,
          validationError: payload.validationError,
        },
        update: {
          fieldId: payload.fieldId,
          rawValue: payload.rawValue,
          normalizedValue: this.toJsonValue(payload.normalizedValue),
          confidence: Number.isFinite(confidence) ? confidence : undefined,
          source: QuoteFieldValueSource.USER_MESSAGE,
          isValid: payload.isValid,
          validationError: payload.validationError,
        },
      });
    }
  }

  private matchesTransitionCondition(
    currentStep: {
      options?: Array<{ value: string; label: string }>;
    },
    transition: QuoteFlowStepTransition,
    answerValue: string,
  ): boolean {
    const normalizedAnswer = this.normalizeForComparison(answerValue);

    if (transition.conditionType === 'ALWAYS') {
      return true;
    }

    if (transition.conditionType === 'BOOLEAN_TRUE') {
      return ['sim', 's', 'yes', 'y', 'true', '1'].includes(normalizedAnswer);
    }

    if (transition.conditionType === 'BOOLEAN_FALSE') {
      return ['nao', 'n', 'no', 'false', '0'].includes(normalizedAnswer);
    }

    const expected = this.normalizeForComparison(
      transition.expectedValue || '',
    );
    if (!normalizedAnswer) {
      return false;
    }

    if (transition.conditionType === 'ANSWER_EQUALS') {
      return expected ? normalizedAnswer === expected : false;
    }

    if (transition.conditionType === 'ANSWER_CONTAINS') {
      return expected ? normalizedAnswer.includes(expected) : false;
    }

    if (transition.conditionType === 'OPTION_VALUE') {
      const matchedOption = this.matchOptionByAnswer(
        currentStep.options || [],
        normalizedAnswer,
      );

      if (!matchedOption) {
        return expected ? normalizedAnswer === expected : false;
      }

      if (!expected) {
        return true;
      }

      const normalizedOptionValue = this.normalizeForComparison(
        matchedOption.value,
      );
      return normalizedOptionValue === expected;
    }

    return false;
  }

  private matchOptionByAnswer(
    options: Array<{ value: string; label: string }>,
    normalizedAnswer: string,
  ): { value: string; label: string } | null {
    if (!normalizedAnswer) {
      return null;
    }

    const answerTokens = normalizedAnswer.split(' ').filter(Boolean);
    for (const option of options) {
      const value = this.normalizeForComparison(option.value || '');
      const label = this.normalizeForComparison(option.label || '');
      const hasDirectMatch =
        normalizedAnswer === value || normalizedAnswer === label;
      const hasContainsMatch =
        (value && normalizedAnswer.includes(value)) ||
        (label && normalizedAnswer.includes(label));
      const optionTokens = new Set(
        `${value} ${label}`.split(' ').filter(Boolean),
      );
      const hasTokenMatch = answerTokens.some((token) =>
        optionTokens.has(token),
      );

      if (hasDirectMatch || hasContainsMatch || hasTokenMatch) {
        return option;
      }
    }

    return null;
  }

  private normalizeTransitionConditionType(
    conditionType: unknown,
  ): QuoteFlowTransitionConditionType {
    const normalized = String(conditionType || '')
      .trim()
      .toUpperCase();
    if (normalized === 'ANSWER_EQUALS') {
      return 'ANSWER_EQUALS';
    }
    if (normalized === 'ANSWER_CONTAINS') {
      return 'ANSWER_CONTAINS';
    }
    if (normalized === 'OPTION_VALUE') {
      return 'OPTION_VALUE';
    }
    if (normalized === 'BOOLEAN_TRUE') {
      return 'BOOLEAN_TRUE';
    }
    if (normalized === 'BOOLEAN_FALSE') {
      return 'BOOLEAN_FALSE';
    }
    return 'ALWAYS';
  }

  private normalizeForComparison(value: string): string {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private isInformationalTerminalStep(step: {
    key?: string;
    title?: string;
    question?: string;
    answerType?: QuoteAnswerType;
    isRequired?: boolean;
    options?: Array<unknown>;
  }): boolean {
    const normalized = this.normalizeForComparison(
      [step.key, step.title, step.question]
        .map((value) => String(value || '').trim())
        .filter(Boolean)
        .join(' '),
    );

    if (!normalized) {
      return false;
    }

    const looksInformational =
      /(previo|pre orcamento|orcamento enviado|enviado|foi enviado|mensagem final|notificacao)/.test(
        normalized,
      );
    const hasSelectableOptions =
      Array.isArray(step.options) && step.options.length > 0;
    const isTextual =
      !step.answerType ||
      step.answerType === QuoteAnswerType.TEXT ||
      step.answerType === QuoteAnswerType.MEDIA;

    return looksInformational && !hasSelectableOptions && isTextual;
  }

  private hydrateFlowTemplateGraph(template: any) {
    return {
      ...template,
      steps: (template.steps || []).map((step: any) => ({
        ...step,
        transitions: this.resolveStepTransitions(step),
        options: (step.options || []).map((option: any) => {
          const metadata = this.toJsonObject(option.metadata);
          const nextStepKey = String(metadata.nextStepKey || '').trim();
          return {
            ...option,
            ...(nextStepKey ? { nextStepKey } : {}),
          };
        }),
      })),
      fields: (template.fields || []).map((field: any) => ({
        ...field,
        config: this.toJsonObject(field.config),
        dependencies: (field.dependencies || []).map((dependency: any) => ({
          ...dependency,
          conditionType: String(dependency.conditionType || 'FIELD_FILLED'),
        })),
      })),
    };
  }

  private async resolveQuoteItemsPricing(
    tenantId: string,
    items: QuoteItemPricingInput[],
  ): Promise<ResolvedQuoteDraftItem[]> {
    const serviceIds = Array.from(
      new Set(
        items
          .map((item) => item.serviceId?.trim())
          .filter((id): id is string => !!id),
      ),
    );

    const variantIds = Array.from(
      new Set(
        items
          .flatMap((item) => item.selectedVariantIds || [])
          .map((id) => String(id || '').trim())
          .filter((id): id is string => !!id),
      ),
    );

    const priceRuleIds = Array.from(
      new Set(
        items
          .map((item) => item.priceRuleId?.trim())
          .filter((id): id is string => !!id),
      ),
    );

    const [services, variants, priceRules] = await Promise.all([
      serviceIds.length > 0
        ? this.prisma.service.findMany({
            where: {
              tenantId,
              id: { in: serviceIds },
              deletedAt: null,
            },
            select: {
              id: true,
              name: true,
              price: true,
            },
          })
        : Promise.resolve([]),
      variantIds.length > 0
        ? this.prisma.serviceVariant.findMany({
            where: {
              tenantId,
              id: { in: variantIds },
              isActive: true,
              service: {
                deletedAt: null,
              },
            },
            select: {
              id: true,
              serviceId: true,
              name: true,
              code: true,
              priceDelta: true,
              metadata: true,
            },
          })
        : Promise.resolve([]),
      priceRuleIds.length > 0
        ? this.prisma.quotePriceRule.findMany({
            where: {
              tenantId,
              id: { in: priceRuleIds },
            },
            select: { id: true },
          })
        : Promise.resolve([]),
    ]);

    const inferredServiceIds = Array.from(
      new Set(variants.map((variant) => variant.serviceId)),
    );
    const requestedServiceIds = Array.from(
      new Set([...serviceIds, ...inferredServiceIds]),
    );

    let resolvedServices = [...services];
    const missingRequestedServiceIds = requestedServiceIds.filter(
      (serviceId) =>
        !resolvedServices.some((service) => service.id === serviceId),
    );

    if (missingRequestedServiceIds.length > 0) {
      const additionalServices = await this.prisma.service.findMany({
        where: {
          tenantId,
          id: { in: missingRequestedServiceIds },
          deletedAt: null,
        },
        select: {
          id: true,
          name: true,
          price: true,
        },
      });

      resolvedServices = [...resolvedServices, ...additionalServices];
    }

    if (
      requestedServiceIds.length > 0 &&
      resolvedServices.length !== requestedServiceIds.length
    ) {
      const foundIds = new Set(resolvedServices.map((service) => service.id));
      const missingIds = requestedServiceIds.filter((id) => !foundIds.has(id));
      throw new NotFoundException(
        `Serviço(s) não encontrado(s): ${missingIds.join(', ')}`,
      );
    }

    if (variantIds.length > 0 && variants.length !== variantIds.length) {
      const foundIds = new Set(variants.map((variant) => variant.id));
      const missingIds = variantIds.filter((id) => !foundIds.has(id));
      throw new NotFoundException(
        `Variante(s) de serviço não encontrada(s): ${missingIds.join(', ')}`,
      );
    }

    if (priceRuleIds.length > 0 && priceRules.length !== priceRuleIds.length) {
      const foundIds = new Set(priceRules.map((rule) => rule.id));
      const missingIds = priceRuleIds.filter((id) => !foundIds.has(id));
      throw new NotFoundException(
        `Regra(s) de preço não encontrada(s): ${missingIds.join(', ')}`,
      );
    }

    const serviceById = new Map(
      resolvedServices.map((service) => [service.id, service]),
    );
    const variantById = new Map(
      variants.map((variant) => [variant.id, variant]),
    );

    return items.map((item) => {
      const quantity = Math.max(1, Number(item.quantity) || 1);
      const selectedVariantIds = Array.from(
        new Set(
          (item.selectedVariantIds || [])
            .map((id) => String(id || '').trim())
            .filter((id): id is string => !!id),
        ),
      );

      const selectedVariants = selectedVariantIds.map((variantId) => {
        const variant = variantById.get(variantId);
        if (!variant) {
          throw new NotFoundException(
            `Variante de serviço não encontrada: ${variantId}`,
          );
        }
        return variant;
      });

      const inferredServiceIds = Array.from(
        new Set(selectedVariants.map((variant) => variant.serviceId)),
      );

      if (!item.serviceId && inferredServiceIds.length > 1) {
        throw new BadRequestException(
          'Selecione variantes do mesmo serviço para o mesmo item de orçamento.',
        );
      }

      const resolvedServiceId =
        item.serviceId?.trim() || inferredServiceIds[0] || undefined;

      for (const variant of selectedVariants) {
        if (resolvedServiceId && variant.serviceId !== resolvedServiceId) {
          throw new BadRequestException(
            'A variante selecionada não pertence ao serviço informado no item.',
          );
        }
      }

      const service = resolvedServiceId
        ? serviceById.get(resolvedServiceId)
        : undefined;

      const baseServicePrice = service
        ? this.normalizeMoney(Number(service.price))
        : 0;
      const variantDeltaTotal = this.normalizeMoney(
        selectedVariants.reduce(
          (sum, variant) => sum + Number(variant.priceDelta ?? 0),
          0,
        ),
      );

      const fallbackUnitPrice = this.normalizeMoney(item.unitPrice);
      const unitPrice = service
        ? this.normalizeMoney(baseServicePrice + variantDeltaTotal)
        : fallbackUnitPrice;

      const lineTotal = this.normalizeMoney(unitPrice * quantity);

      const inputDescription = String(item.description || '').trim();
      const description =
        inputDescription ||
        String(service?.name || '').trim() ||
        'Item do orçamento';

      const variantSnapshots: QuoteItemVariantSnapshot[] = selectedVariants.map(
        (variant) => {
          const variantMetadata = this.toJsonObject(variant.metadata);
          return {
            serviceVariantId: variant.id,
            name: variant.name,
            code: variant.code,
            priceDelta: this.normalizeMoney(Number(variant.priceDelta ?? 0)),
            ...(Object.keys(variantMetadata).length > 0
              ? { metadata: variantMetadata }
              : {}),
          };
        },
      );

      const baseMetadata = this.toJsonObject(item.metadata);
      const composedMetadata: Record<string, unknown> = {
        ...baseMetadata,
        priceComposition: {
          source: service ? 'SERVICE_BASE_PLUS_VARIANTS' : 'MANUAL_UNIT_PRICE',
          baseServicePrice,
          variantDeltaTotal,
          resolvedUnitPrice: unitPrice,
          selectedVariantIds,
        },
      };

      return {
        description,
        quantity,
        unitPrice,
        serviceId: resolvedServiceId,
        priceRuleId: item.priceRuleId?.trim() || undefined,
        metadata: composedMetadata,
        selectedVariants: variantSnapshots,
      };
    });
  }

  private normalizeMoney(value?: number | null): number {
    const parsed = Number(value ?? 0);
    if (!Number.isFinite(parsed)) {
      return 0;
    }

    return Number(parsed.toFixed(2));
  }

  private toJsonValue(value?: unknown): Prisma.InputJsonValue | undefined {
    if (value === undefined) {
      return undefined;
    }

    if (value === null) {
      return undefined;
    }

    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      Array.isArray(value) ||
      (value && typeof value === 'object')
    ) {
      return value as Prisma.InputJsonValue;
    }

    return String(value) as Prisma.InputJsonValue;
  }

  private toJsonObject(value: unknown): Record<string, unknown> {
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      value !== null
    ) {
      return { ...(value as Record<string, unknown>) };
    }

    return {};
  }
}
