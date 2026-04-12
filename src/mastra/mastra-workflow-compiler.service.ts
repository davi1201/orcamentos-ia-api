import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CompiledWorkflowField,
  CompiledWorkflowPhase,
  CompiledWorkflowStep,
  CompiledWorkflowTemplate,
} from '../workflow-engine';
import { resolveSalesStageToolNames } from '../workflow-engine/tool-registry.service';

export type CompiledAiQuestion = {
  id: string;
  text: string;
  stage: string;
  isRequired: boolean;
  type: string;
};

export type CompiledQuoteStep = CompiledWorkflowStep;
export type CompiledQuoteField = CompiledWorkflowField;

export type CompiledTenantWorkflow = {
  tenantId: string;
  activePipelineStages: string[];
  aiQuestions: CompiledAiQuestion[];
  workflows: CompiledWorkflowTemplate[];
  quoteTemplate: {
    id: string;
    name: string;
    version: number;
    entryStepKey: string | null;
    entryPhaseKey: string | null;
    priority: number;
    triggerIntents: string[];
    triggerKeywords: string[];
    phases: CompiledWorkflowPhase[];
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
    const [tenant, quoteTemplates] = await Promise.all([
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
      this.prisma.quoteFlowTemplate.findMany({
        where: {
          tenantId,
          isActive: true,
        },
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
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

    const workflows = quoteTemplates.map((template, index) =>
      this.compileTemplate(template as any, index),
    );
    const primaryWorkflow = workflows[0] || null;

    return {
      tenantId,
      activePipelineStages,
      aiQuestions,
      workflows,
      quoteTemplate: primaryWorkflow
        ? {
            id: primaryWorkflow.id,
            name: primaryWorkflow.name,
            version: primaryWorkflow.version,
            entryStepKey: primaryWorkflow.entryStepKey,
            entryPhaseKey: primaryWorkflow.entryPhaseKey,
            priority: primaryWorkflow.priority,
            triggerIntents: primaryWorkflow.triggerIntents,
            triggerKeywords: primaryWorkflow.triggerKeywords,
            phases: primaryWorkflow.phases,
            steps: primaryWorkflow.steps,
            fields: primaryWorkflow.fields,
          }
        : null,
    };
  }

  private compileTemplate(
    template: any,
    index: number,
  ): CompiledWorkflowTemplate {
    const steps: CompiledWorkflowStep[] = (template.steps || []).map(
      (step: any) => {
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
          options: (step.options || []).map((option: any) => ({
            label: option.label,
            value: option.value,
            nextStepKey: this.extractNextStepKey(option.metadata),
          })),
          executionMode:
            this.normalizeExecutionMode(step.executionMode) ||
            this.inferExecutionMode(step, policy.suggestedTools),
          phaseKey: step.phase?.key || this.inferPhaseKey(policy.inferredStage),
        };
      },
    );

    const phases =
      Array.isArray(template.phases) && template.phases.length > 0
        ? this.compileDbPhases(template.phases, steps)
        : this.buildPhasesFromSteps(steps);

    const fields: CompiledWorkflowField[] = (template.fields || []).map(
      (field: any) => ({
        key: field.key,
        label: field.label,
        answerType: String(field.answerType),
        isRequired: !!field.isRequired,
        order: field.order,
        sourceStepKey: field.sourceStepKey,
        dependencies: (field.dependencies || []).map((dependency: any) => ({
          dependsOnFieldKey: dependency.dependsOnFieldKey,
          conditionType: String(dependency.conditionType),
          ...(dependency.expectedValue
            ? { expectedValue: dependency.expectedValue }
            : {}),
        })),
      }),
    );

    const triggerKeywords = this.inferTriggerKeywords(template, steps);

    return {
      id: template.id,
      name: template.name,
      version: template.version,
      entryStepKey: template.entryStepKey || steps[0]?.key || null,
      entryPhaseKey: template.entryPhaseKey || phases[0]?.key || null,
      priority: Number.isFinite(Number(template.priority))
        ? Number(template.priority)
        : 100 + index,
      triggerIntents:
        Array.isArray(template.triggerIntents) && template.triggerIntents.length
          ? template.triggerIntents
          : ['NEW_SALES'],
      triggerKeywords:
        Array.isArray(template.triggerKeywords) &&
        template.triggerKeywords.length
          ? template.triggerKeywords
          : triggerKeywords,
      phases,
      steps,
      fields,
    };
  }

  private compileDbPhases(
    dbPhases: any[],
    steps: CompiledWorkflowStep[],
  ): CompiledWorkflowPhase[] {
    return dbPhases.map((phase) => {
      const availableTools = new Set<string>(phase.availableTools || []);
      for (const step of steps.filter(
        (candidate) => candidate.phaseKey === phase.key,
      )) {
        for (const tool of step.suggestedTools || []) {
          availableTools.add(tool);
        }
      }

      return {
        key: phase.key,
        name: phase.name,
        order: phase.order,
        purposePrompt: phase.purposePrompt,
        availableTools: Array.from(availableTools),
        allowReturn: !!phase.allowReturn,
        exitConditions:
          phase.exitConditions && typeof phase.exitConditions === 'object'
            ? (phase.exitConditions as Record<string, unknown>)
            : null,
      };
    });
  }

  private buildPhasesFromSteps(
    steps: CompiledWorkflowStep[],
  ): CompiledWorkflowPhase[] {
    const phaseMap = new Map<
      string,
      {
        key: string;
        name: string;
        order: number;
        purposePrompt: string;
        availableTools: Set<string>;
      }
    >();

    for (const step of steps) {
      const phase = this.getPhaseDefinition(step.phaseKey);
      const current = phaseMap.get(phase.key) || {
        ...phase,
        availableTools: new Set<string>(),
      };

      for (const tool of resolveSalesStageToolNames(
        this.phaseKeyToLegacyStage(phase.key),
      )) {
        current.availableTools.add(tool);
      }

      for (const tool of step.suggestedTools || []) {
        current.availableTools.add(tool);
      }

      phaseMap.set(phase.key, current);
    }

    return Array.from(phaseMap.values())
      .sort((a, b) => a.order - b.order)
      .map((phase) => ({
        key: phase.key,
        name: phase.name,
        order: phase.order,
        purposePrompt: phase.purposePrompt,
        availableTools: Array.from(phase.availableTools),
        allowReturn: phase.key !== 'booking',
      }));
  }

  private getPhaseDefinition(phaseKey: string): {
    key: string;
    name: string;
    order: number;
    purposePrompt: string;
  } {
    switch (phaseKey) {
      case 'gathering':
        return {
          key: 'gathering',
          name: 'Coleta de dados',
          order: 1,
          purposePrompt:
            'Coletar dados basicos do cliente para iniciar o atendimento.',
        };
      case 'qualifying':
        return {
          key: 'qualifying',
          name: 'Triagem',
          order: 2,
          purposePrompt:
            'Entender necessidade do cliente com perguntas de qualificação.',
        };
      case 'presenting':
        return {
          key: 'presenting',
          name: 'Apresentacao de solucao',
          order: 3,
          purposePrompt:
            'Apresentar servicos e orientar o cliente para a melhor opcao.',
        };
      default:
        return {
          key: 'booking',
          name: 'Conclusao',
          order: 4,
          purposePrompt:
            'Concluir atendimento com disponibilidade, pagamento e fechamento.',
        };
    }
  }

  private phaseKeyToLegacyStage(phaseKey: string): string {
    switch (phaseKey) {
      case 'gathering':
        return 'GATHERING';
      case 'qualifying':
        return 'QUALIFYING';
      case 'presenting':
        return 'PRESENTING';
      default:
        return 'BOOKING';
    }
  }

  private inferPhaseKey(inferredStage: string): string {
    switch (inferredStage) {
      case 'CLIENT_DATA':
        return 'gathering';
      case 'QUALIFICATION':
        return 'qualifying';
      case 'SERVICE_DISCOVERY':
      case 'PROFESSIONAL_SELECTION':
      case 'FAQ':
        return 'presenting';
      default:
        return 'booking';
    }
  }

  private inferExecutionMode(step: any, inferredTools: string[]) {
    const answerType = String(step?.answerType || 'TEXT').toUpperCase();
    if (!inferredTools.length) {
      if (
        answerType === 'CHOICE' ||
        answerType === 'MULTI_CHOICE' ||
        answerType === 'BOOLEAN' ||
        answerType === 'NUMBER'
      ) {
        return 'DETERMINISTIC' as const;
      }
      return 'HYBRID' as const;
    }

    return 'LLM' as const;
  }

  private normalizeExecutionMode(value: unknown) {
    const normalized = String(value || '').toUpperCase();
    if (
      normalized === 'DETERMINISTIC' ||
      normalized === 'LLM' ||
      normalized === 'HYBRID'
    ) {
      return normalized as 'DETERMINISTIC' | 'LLM' | 'HYBRID';
    }

    return null;
  }

  private inferTriggerKeywords(
    template: { name?: string | null },
    steps: CompiledWorkflowStep[],
  ): string[] {
    const keywords = new Set<string>();

    const templateName = this.normalizeText(String(template.name || ''));
    for (const token of templateName.split(' ').filter(Boolean)) {
      if (token.length >= 4) {
        keywords.add(token);
      }
    }

    for (const step of steps.slice(0, 4)) {
      const normalized = this.normalizeText(
        `${step.title} ${step.question} ${step.options.map((option) => option.label).join(' ')}`,
      );
      for (const token of normalized.split(' ').filter(Boolean)) {
        if (token.length >= 5) {
          keywords.add(token);
        }
      }
    }

    return Array.from(keywords).slice(0, 20);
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

    if (workflow.workflows.length > 0) {
      lines.push(
        `Workflows ativos para este tenant: ${workflow.workflows.map((item) => `${item.name}(p:${item.priority})`).join(' | ')}`,
      );
    }

    if (workflow.quoteTemplate) {
      lines.push(
        `Template de orcamento ativo: ${workflow.quoteTemplate.name} (v${workflow.quoteTemplate.version})`,
      );
      lines.push(
        `Fase de entrada configurada: ${workflow.quoteTemplate.entryPhaseKey || 'gathering'}`,
      );
      if (workflow.quoteTemplate.entryStepKey) {
        lines.push(
          `Etapa de entrada configurada: ${workflow.quoteTemplate.entryStepKey}`,
        );
      }
      if (workflow.quoteTemplate.phases.length > 0) {
        lines.push('Fases do workflow ativo:');
        workflow.quoteTemplate.phases.forEach((phase) => {
          lines.push(
            `- [${phase.order}] ${phase.name} (${phase.key}) | tools: ${phase.availableTools.join(', ') || 'nenhuma'}`,
          );
        });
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
        lines.push(`  * Modo de execucao: ${step.executionMode}`);
        lines.push(`  * Fase: ${step.phaseKey}`);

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
