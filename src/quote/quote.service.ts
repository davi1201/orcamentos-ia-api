import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateQuoteFlowTemplateDto } from './dto/create-quote-flow-template.dto';
import { UpsertQuotePriceRuleDto } from './dto/upsert-quote-price-rule.dto';
import { CreateQuoteDraftDto } from './dto/create-quote-draft.dto';
import { ListQuoteDraftsQueryDto } from './dto/list-quote-drafts-query.dto';
import { UpdateQuoteStatusDto } from './dto/update-quote-status.dto';
import {
  Prisma,
  QuoteApprovalStatus,
  QuoteConversationStatus,
  QuoteStatus,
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

type DraftTotals = {
  subtotal: number;
  displacementFee: number;
  discountTotal: number;
  totalAmount: number;
};

@Injectable()
export class QuoteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calculationService: QuoteCalculationService,
    private readonly quotePdfService: QuotePdfService,
    private readonly appointmentService: AppointmentService,
    private readonly whatsappService: WhatsappService,
  ) {}

  calculate(dto: CalculateQuoteDto) {
    return this.calculationService.calculate(
      dto.items,
      dto.displacementFee,
      dto.discountTotal,
    );
  }

  async createFlowTemplate(tenantId: string, dto: CreateQuoteFlowTemplateDto) {
    const templateId = await this.prisma.$transaction(async (tx) => {
      const template = await tx.quoteFlowTemplate.create({
        data: {
          tenantId,
          name: dto.name,
          version: dto.version ?? 1,
          isActive: dto.isActive ?? true,
        },
      });

      const sortedSteps = [...dto.steps].sort(
        (a, b) => (a.order ?? 0) - (b.order ?? 0),
      );

      for (let stepIndex = 0; stepIndex < sortedSteps.length; stepIndex++) {
        const step = sortedSteps[stepIndex];
        const sortedOptions = [...(step.options ?? [])].sort(
          (a, b) => (a.order ?? 0) - (b.order ?? 0),
        );

        await tx.quoteFlowStep.create({
          data: {
            templateId: template.id,
            key: step.key,
            title: step.title,
            question: step.question,
            answerType: step.answerType ?? 'TEXT',
            isRequired: step.isRequired ?? true,
            order: step.order ?? stepIndex,
            config: this.toJsonValue(step.config),
            options:
              sortedOptions.length > 0
                ? {
                    create: sortedOptions.map((option, optionIndex) => ({
                      label: option.label,
                      value: option.value,
                      order: option.order ?? optionIndex,
                      priceDelta: option.priceDelta,
                      metadata: this.toJsonValue(option.metadata),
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
    return this.prisma.quoteFlowTemplate.findMany({
      where: { tenantId },
      orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
      include: {
        steps: {
          orderBy: { order: 'asc' },
          include: {
            options: {
              orderBy: { order: 'asc' },
            },
          },
        },
      },
    });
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

    const normalizedItems = dto.items.map((item) => {
      const quantity = Math.max(1, item.quantity);
      const unitPrice = this.normalizeMoney(item.unitPrice);
      const lineTotal = this.normalizeMoney(unitPrice * quantity);

      return {
        description: item.description,
        quantity,
        unitPrice,
        lineTotal,
        serviceId: item.serviceId,
        priceRuleId: item.priceRuleId,
        metadata: this.toJsonValue(item.metadata),
      };
    });

    const totals = this.computeDraftTotals(
      normalizedItems,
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
          create: normalizedItems,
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
          items: true,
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
        collectedAnswers: {},
        status: QuoteConversationStatus.IN_PROGRESS,
        ...(dto.intent ? { lastIntent: dto.intent } : {}),
      },
      update: {
        ...(dto.templateId ? { templateId: dto.templateId } : {}),
        ...(dto.intent ? { lastIntent: dto.intent } : {}),
      },
    });

    const templateId = dto.templateId ?? state.templateId;
    const steps = templateId
      ? await this.prisma.quoteFlowStep.findMany({
          where: { templateId },
          select: {
            key: true,
            order: true,
            title: true,
            question: true,
            answerType: true,
            isRequired: true,
          },
          orderBy: { order: 'asc' },
        })
      : [];

    let currentStepOrder = state.currentStepOrder ?? 0;
    let currentStepKey = state.currentStepKey ?? null;

    if (!currentStepKey && steps.length > 0) {
      currentStepOrder = 0;
      currentStepKey = steps[0].key;
    }

    const collectedAnswers = this.toJsonObject(state.collectedAnswers);

    if (dto.answerValue && currentStepKey) {
      collectedAnswers[currentStepKey] = dto.answerValue;
      const nextStepOrder = currentStepOrder + 1;

      if (nextStepOrder < steps.length) {
        currentStepOrder = nextStepOrder;
        currentStepKey = steps[nextStepOrder].key;
      } else {
        currentStepOrder = nextStepOrder;
        currentStepKey = null;
      }
    }

    const isCompleted = steps.length > 0 && currentStepOrder >= steps.length;
    const nextStep =
      !isCompleted && currentStepKey
        ? steps.find((step) => step.key === currentStepKey) || null
        : null;

    const updatedState = await this.prisma.quoteConversationState.update({
      where: { id: state.id },
      data: {
        currentStepOrder,
        currentStepKey,
        collectedAnswers: collectedAnswers as Prisma.InputJsonValue,
        status: isCompleted
          ? QuoteConversationStatus.COMPLETED
          : QuoteConversationStatus.WAITING_CUSTOMER,
      },
    });

    return {
      state: updatedState,
      nextStep,
      isCompleted,
    };
  }

  async generatePdf(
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
        `Seu pré-orçamento está pronto! Acesse o PDF aqui: ${publicUrl}`,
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
    const quote = await this.prisma.quoteDraft.findFirst({
      where: { id: quoteId, tenantId },
      include: {
        items: {
          select: {
            id: true,
            serviceId: true,
          },
        },
      },
    });

    if (!quote) {
      throw new NotFoundException('Pré-orçamento não encontrado');
    }

    const now = new Date();

    const approval = await this.prisma.quoteApproval.create({
      data: {
        quoteDraftId: quote.id,
        tenantId,
        clientId: quote.clientId,
        status: QuoteApprovalStatus.APPROVED,
        channel: dto.channel ?? 'WHATSAPP',
        approvedBy: dto.approvedBy,
        clientMessage: dto.clientMessage,
        approvedAt: now,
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

    let appointment: Awaited<ReturnType<AppointmentService['create']>> | null =
      null;

    if (dto.schedule) {
      const scheduleServiceIds =
        dto.schedule.serviceIds && dto.schedule.serviceIds.length > 0
          ? dto.schedule.serviceIds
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
        professionalId: dto.schedule.professionalId,
        startAt: dto.schedule.startAt,
        serviceIds: scheduleServiceIds,
        channel: 'QUOTE_APPROVAL',
        notes:
          dto.schedule.notes ||
          `Agendamento convertido do pré-orçamento ${quote.id}`,
        attendeeName: dto.schedule.attendeeName,
        attendeePhone: dto.schedule.attendeePhone,
      };

      appointment = await this.appointmentService.create(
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
    }

    return {
      approval,
      appointment,
      quote: await this.findDraftById(tenantId, quoteId),
    };
  }

  private async findFlowTemplateById(tenantId: string, templateId: string) {
    const template = await this.prisma.quoteFlowTemplate.findFirst({
      where: { id: templateId, tenantId },
      include: {
        steps: {
          orderBy: { order: 'asc' },
          include: {
            options: {
              orderBy: { order: 'asc' },
            },
          },
        },
      },
    });

    if (!template) {
      throw new NotFoundException('Template de fluxo não encontrado');
    }

    return template;
  }

  private computeDraftTotals(
    items: Array<{ lineTotal: number }>,
    displacementFee?: number,
    discountTotal?: number,
  ): DraftTotals {
    const subtotal = this.normalizeMoney(
      items.reduce((sum, item) => sum + item.lineTotal, 0),
    );

    const normalizedDisplacementFee = this.normalizeMoney(displacementFee);
    const normalizedDiscountTotal = this.normalizeMoney(discountTotal);

    const totalAmount = this.normalizeMoney(
      subtotal + normalizedDisplacementFee - normalizedDiscountTotal,
    );

    return {
      subtotal,
      displacementFee: normalizedDisplacementFee,
      discountTotal: normalizedDiscountTotal,
      totalAmount,
    };
  }

  private normalizeMoney(value?: number | null): number {
    const parsed = Number(value ?? 0);
    if (!Number.isFinite(parsed)) {
      return 0;
    }

    return Number(parsed.toFixed(2));
  }

  private toJsonValue(
    value?: Record<string, unknown>,
  ): Prisma.InputJsonValue | undefined {
    if (!value) {
      return undefined;
    }

    return value as Prisma.InputJsonValue;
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
