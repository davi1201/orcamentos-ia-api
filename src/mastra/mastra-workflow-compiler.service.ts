import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type CompiledAiQuestion = {
  id: string;
  text: string;
  stage: string;
  isRequired: boolean;
  type: string;
};

export type CompiledQuoteStep = {
  key: string;
  title: string;
  question: string;
  order: number;
  answerType: string;
  isRequired: boolean;
  nextStepKey: string | null;
  transitions: Array<{
    targetStepKey: string;
    conditionType: string;
    expectedValue?: string;
    priority: number;
  }>;
  inferredStage: string;
  suggestedTools: string[];
  options: Array<{
    label: string;
    value: string;
    nextStepKey: string | null;
  }>;
};
export type CompiledQuoteField = {
  key: string;
  label: string;
  answerType: string;
  isRequired: boolean;
  order: number;
  sourceStepKey: string | null;
  dependencies: Array<{
    dependsOnFieldKey: string;
    conditionType: string;
    expectedValue?: string;
  }>;
};

export type CompiledTenantWorkflow = {
  tenantId: string;
  activePipelineStages: string[];
  aiQuestions: CompiledAiQuestion[];
  quoteTemplate: {
    id: string;
    name: string;
    version: number;
    entryStepKey: string | null;
    steps: CompiledQuoteStep[];
    fields: CompiledQuoteField[];
  } | null;
};

@Injectable()
export class MastraWorkflowCompilerService {
  constructor(private readonly prisma: PrismaService) {}

  async compileTenantWorkflow(
    tenantId: string,
  ): Promise<CompiledTenantWorkflow> {
    const [tenant, quoteTemplate] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        include: {
          businessType: {
            select: {
              activePipelineStages: true,
            },
          },
          aiConfig: {
            include: {
              questions: {
                orderBy: { order: 'asc' },
              },
            },
          },
        },
      }),
      this.prisma.quoteFlowTemplate.findFirst({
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
      }),
    ]);

    const activePipelineStages = tenant?.businessType?.activePipelineStages
      ?.length
      ? tenant.businessType.activePipelineStages
      : ['GATHERING', 'QUALIFYING', 'PRESENTING', 'BOOKING'];

    const aiQuestions: CompiledAiQuestion[] =
      tenant?.aiConfig?.questions?.map((question) => ({
        id: question.id,
        text: question.text,
        stage: String(question.stage),
        isRequired: !!question.isRequired,
        type: String(question.type),
      })) || [];

    return {
      tenantId,
      activePipelineStages,
      aiQuestions,
      quoteTemplate: quoteTemplate
        ? {
            id: quoteTemplate.id,
            name: quoteTemplate.name,
            version: quoteTemplate.version,
            entryStepKey: quoteTemplate.entryStepKey,
            steps: quoteTemplate.steps.map((step) => {
              const policy = this.inferStepPolicy(step);
              const transitions = this.resolveStepTransitions(step);
              const defaultTransition = transitions.find(
                (transition) => transition.conditionType === 'ALWAYS',
              );

              return {
                key: step.key,
                title: step.title,
                question: step.question,
                order: step.order,
                answerType: String(step.answerType),
                isRequired: !!step.isRequired,
                nextStepKey:
                  defaultTransition?.targetStepKey ||
                  this.extractNextStepKey(step.config),
                transitions,
                inferredStage: policy.inferredStage,
                suggestedTools: policy.suggestedTools,
                options: step.options.map((option) => ({
                  label: option.label,
                  value: option.value,
                  nextStepKey: this.extractNextStepKey(option.metadata),
                })),
              };
            }),
            fields: quoteTemplate.fields.map((field) => ({
              key: field.key,
              label: field.label,
              answerType: String(field.answerType),
              isRequired: !!field.isRequired,
              order: field.order,
              sourceStepKey: field.sourceStepKey,
              dependencies: (field.dependencies || []).map((dependency) => ({
                dependsOnFieldKey: dependency.dependsOnFieldKey,
                conditionType: String(dependency.conditionType),
                ...(dependency.expectedValue
                  ? { expectedValue: dependency.expectedValue }
                  : {}),
              })),
            })),
          }
        : null,
    };
  }

  buildWorkflowPrompt(workflow: CompiledTenantWorkflow): string {
    const lines: string[] = [];

    lines.push('[WORKFLOW_DB_RUNTIME]');
    lines.push(
      `Pipeline ativo para este tenant: ${workflow.activePipelineStages.join(' -> ')}`,
    );

    if (workflow.aiQuestions.length > 0) {
      lines.push('Perguntas de triagem obrigatorias por configuracao:');
      workflow.aiQuestions.forEach((question, index) => {
        const required = question.isRequired ? 'obrigatoria' : 'opcional';
        lines.push(
          `${index + 1}. [${question.stage}] (${required}) ${question.text}`,
        );
      });
    } else {
      lines.push('Nao existem perguntas de triagem customizadas ativas.');
    }

    if (workflow.quoteTemplate) {
      lines.push(
        `Template de orcamento ativo: ${workflow.quoteTemplate.name} (v${workflow.quoteTemplate.version})`,
      );
      if (workflow.quoteTemplate.entryStepKey) {
        lines.push(
          `Etapa de entrada configurada: ${workflow.quoteTemplate.entryStepKey}`,
        );
      }
      lines.push(
        'Use as ferramentas de quote para navegar pelos passos de orcamento.',
      );
      lines.push(
        'Regras obrigatorias de execucao do workflow: sempre chame quote_get_workflow_status no inicio do turno e use quote_answer_step para avancar quando houver resposta do cliente para a pergunta atual.',
      );
      workflow.quoteTemplate.steps.forEach((step) => {
        const requirement = step.isRequired ? 'obrigatoria' : 'opcional';
        lines.push(
          `- Step ${step.order + 1} (${step.key}) [${step.answerType}, ${requirement}]: ${step.question}`,
        );
        lines.push(`  * Etapa inferida: ${step.inferredStage}`);
        lines.push(
          `  * Ferramentas inferidas automaticamente: ${step.suggestedTools.length > 0 ? step.suggestedTools.join(', ') : 'nenhuma'}`,
        );

        if (step.options.length > 0) {
          step.options.forEach((option) => {
            const transition = option.nextStepKey
              ? ` -> next:${option.nextStepKey}`
              : '';
            lines.push(
              `  * Opcao "${option.label}" (valor: ${option.value})${transition}`,
            );
          });
        }

        if (step.nextStepKey) {
          lines.push(`  * Transicao padrao: ${step.nextStepKey}`);
        }

        if (step.transitions.length > 0) {
          step.transitions.forEach((transition) => {
            const expected = transition.expectedValue
              ? ` ${transition.expectedValue}`
              : '';
            lines.push(
              `  * Transicao [${transition.conditionType}${expected}] -> ${transition.targetStepKey}`,
            );
          });
        }
      });

      if (workflow.quoteTemplate.fields.length > 0) {
        lines.push('Campos de coleta e dependencias:');
        workflow.quoteTemplate.fields.forEach((field) => {
          const required = field.isRequired ? 'obrigatorio' : 'opcional';
          lines.push(
            `- Campo ${field.order + 1} (${field.key}) [${field.answerType}, ${required}] => ${field.label}`,
          );

          if (field.sourceStepKey) {
            lines.push(`  * Origem de pergunta: ${field.sourceStepKey}`);
          }

          if (field.dependencies.length > 0) {
            field.dependencies.forEach((dependency) => {
              const expected = dependency.expectedValue
                ? ` ${dependency.expectedValue}`
                : '';
              lines.push(
                `  * Depende de ${dependency.dependsOnFieldKey} com regra ${dependency.conditionType}${expected}`,
              );
            });
          }
        });
      }
    } else {
      lines.push('Nao existe template de orcamento ativo para este tenant.');
    }

    lines.push(
      'Nunca invente etapas, perguntas ou transicoes fora da configuracao carregada do banco.',
    );
    lines.push(
      'O tenant nao precisa configurar ferramentas: o sistema infere as tools por etapa e libera apenas as necessarias no runtime.',
    );

    return lines.join('\n');
  }

  private inferStepPolicy(step: {
    key: string;
    title: string | null;
    question: string;
    options?: Array<{ label: string; value: string }>;
  }): { inferredStage: string; suggestedTools: string[] } {
    const textParts = [step.key, step.title || '', step.question || ''];
    if (Array.isArray(step.options) && step.options.length > 0) {
      textParts.push(
        step.options
          .map((option) => `${option.label} ${option.value}`)
          .join(' '),
      );
    }

    const normalized = this.normalizeText(textParts.join(' '));
    const tools = new Set<string>();

    const hasAny = (...keywords: string[]) =>
      keywords.some((keyword) => normalized.includes(keyword));

    const isServiceDiscovery = hasAny(
      'servico',
      'servicos',
      'instalacao',
      'manutencao',
      'limpeza',
      'btu',
      'orcamento',
      'categoria',
    );
    const isProfessionalSelection = hasAny(
      'profissional',
      'tecnico',
      'tecnica',
      'especialista',
      'atendente',
    );
    const isScheduling = hasAny(
      'data',
      'horario',
      'agenda',
      'periodo',
      'manha',
      'tarde',
      'noite',
      'dia',
    );
    const isPayment = hasAny(
      'pagamento',
      'pagar',
      'pix',
      'cartao',
      'debito',
      'credito',
      'dinheiro',
      'forma de pagamento',
    );
    const isClientData = hasAny(
      'nome',
      'cpf',
      'cnpj',
      'nascimento',
      'endereco',
      'telefone',
      'contato',
    );
    const isPackage = hasAny('pacote', 'assinatura', 'mensalidade', 'plano');
    const isUrgent = hasAny('urgente', 'urgencia', 'encaixe');
    const isComplaint = hasAny('reclamacao', 'reclamar', 'insatisfacao');
    const isFaq = hasAny(
      'horario de funcionamento',
      'endereco',
      'onde fica',
      'convenio',
      'duvida',
      'faq',
      'metodo',
    );
    const isBookingConfirmation = hasAny(
      'confirmar agendamento',
      'confirmar',
      'fechar agendamento',
      'agendar',
      'finalizar',
    );

    if (isServiceDiscovery) {
      tools.add('list_service_categories');
      tools.add('list_services');
      tools.add('select_services');
    }

    if (isProfessionalSelection) {
      tools.add('list_professionals');
    }

    if (isScheduling) {
      tools.add('get_available_slots');
    }

    if (isPayment) {
      tools.add('select_payment_method');
    }

    if (isClientData) {
      if (hasAny('nome')) {
        tools.add('update_client_name');
      }
      if (hasAny('cpf', 'cnpj')) {
        tools.add('update_client_cpf');
      }
      if (hasAny('nascimento')) {
        tools.add('update_client_birth_date');
      }
      if (!hasAny('nome', 'cpf', 'cnpj', 'nascimento')) {
        tools.add('save_custom_answer');
      }
    }

    if (isPackage) {
      tools.add('list_service_packages');
      tools.add('get_client_active_packages');
      tools.add('check_subscription_balance');
      tools.add('buy_package');
    }

    if (isUrgent) {
      tools.add('register_urgent_queue');
    }

    if (isComplaint) {
      tools.add('register_complaint');
    }

    if (isFaq) {
      tools.add('get_business_hours');
      tools.add('get_tenant_faq_info');
    }

    if (isBookingConfirmation) {
      tools.add('create_appointment');
    }

    const inferredStage = isBookingConfirmation
      ? 'BOOKING_CONFIRMATION'
      : isScheduling
        ? 'SCHEDULING'
        : isPayment
          ? 'PAYMENT'
          : isProfessionalSelection
            ? 'PROFESSIONAL_SELECTION'
            : isServiceDiscovery
              ? 'SERVICE_DISCOVERY'
              : isClientData
                ? 'CLIENT_DATA'
                : isFaq
                  ? 'FAQ'
                  : 'QUALIFICATION';

    return {
      inferredStage,
      suggestedTools: Array.from(tools),
    };
  }

  private normalizeText(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private extractNextStepKey(value: unknown): string | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }

    const nextStepKey = (value as Record<string, unknown>).nextStepKey;
    if (typeof nextStepKey !== 'string') {
      return null;
    }

    const normalized = nextStepKey.trim();
    return normalized.length > 0 ? normalized : null;
  }

  private resolveStepTransitions(step: {
    config?: unknown;
    options?: Array<{ value: string; order: number; metadata?: unknown }>;
  }): Array<{
    targetStepKey: string;
    conditionType: string;
    expectedValue?: string;
    priority: number;
  }> {
    const transitions: Array<{
      targetStepKey: string;
      conditionType: string;
      expectedValue?: string;
      priority: number;
    }> = [];

    const pushTransition = (
      candidate: {
        targetStepKey?: string;
        conditionType?: string;
        expectedValue?: string;
        priority?: number;
      },
      fallbackPriority: number,
    ) => {
      const targetStepKey = String(candidate.targetStepKey || '').trim();
      if (!targetStepKey) {
        return;
      }

      const conditionType = this.normalizeTransitionConditionType(
        candidate.conditionType,
      );
      const expectedValue = String(candidate.expectedValue || '').trim();
      const priority = Number.isFinite(Number(candidate.priority))
        ? Math.max(0, Math.floor(Number(candidate.priority)))
        : fallbackPriority;

      transitions.push({
        targetStepKey,
        conditionType,
        ...(expectedValue ? { expectedValue } : {}),
        priority,
      });
    };

    if (
      step.config &&
      typeof step.config === 'object' &&
      !Array.isArray(step.config)
    ) {
      const stepConfig = step.config as Record<string, unknown>;
      const graph =
        stepConfig.graph &&
        typeof stepConfig.graph === 'object' &&
        !Array.isArray(stepConfig.graph)
          ? (stepConfig.graph as Record<string, unknown>)
          : {};

      const rawTransitions = Array.isArray(graph.transitions)
        ? graph.transitions
        : Array.isArray(stepConfig.transitions)
          ? stepConfig.transitions
          : [];

      rawTransitions.forEach((rawTransition, index) => {
        if (!rawTransition || typeof rawTransition !== 'object') {
          return;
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
            conditionType:
              typeof transition.conditionType === 'string'
                ? transition.conditionType
                : undefined,
            expectedValue:
              typeof transition.expectedValue === 'string'
                ? transition.expectedValue
                : undefined,
            priority:
              typeof transition.priority === 'number'
                ? transition.priority
                : undefined,
          },
          index,
        );
      });

      if (typeof stepConfig.nextStepKey === 'string') {
        pushTransition(
          {
            targetStepKey: stepConfig.nextStepKey,
            conditionType: 'ALWAYS',
            priority: Number.MAX_SAFE_INTEGER,
          },
          Number.MAX_SAFE_INTEGER,
        );
      }
    }

    (step.options || []).forEach((option, index) => {
      const metadata =
        option.metadata &&
        typeof option.metadata === 'object' &&
        !Array.isArray(option.metadata)
          ? (option.metadata as Record<string, unknown>)
          : {};
      const optionNextStepKey = String(metadata.nextStepKey || '').trim();
      if (!optionNextStepKey) {
        return;
      }

      pushTransition(
        {
          targetStepKey: optionNextStepKey,
          conditionType: 'OPTION_VALUE',
          expectedValue: option.value,
          priority: option.order ?? index,
        },
        option.order ?? index,
      );
    });

    const deduped = new Map<string, (typeof transitions)[number]>();
    for (const transition of transitions) {
      const key = [
        transition.targetStepKey,
        transition.conditionType,
        transition.expectedValue || '',
      ].join('|');
      const existing = deduped.get(key);
      if (!existing || transition.priority < existing.priority) {
        deduped.set(key, transition);
      }
    }

    return Array.from(deduped.values()).sort((a, b) => a.priority - b.priority);
  }

  private normalizeTransitionConditionType(value: unknown): string {
    const normalized = String(value || '')
      .trim()
      .toUpperCase();
    if (
      normalized === 'ANSWER_EQUALS' ||
      normalized === 'ANSWER_CONTAINS' ||
      normalized === 'OPTION_VALUE' ||
      normalized === 'BOOLEAN_TRUE' ||
      normalized === 'BOOLEAN_FALSE'
    ) {
      return normalized;
    }

    return 'ALWAYS';
  }
}
