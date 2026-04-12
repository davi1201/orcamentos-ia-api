import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Agent } from '@mastra/core/agent';
import { createTool } from '@mastra/core/tools';
import { google } from '@ai-sdk/google';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AiToolExecutorService } from '../ai-agent/ai-tool-executor.service';
import { AiPromptBuilderService } from '../ai-agent/ai-prompt-builder.service';
import { PipelineManagerService } from '../ai-agent/pipeline-manager.service';
import { BusinessProfileResolver } from '../ai-agent/profiles/business-profile.resolver';
import {
  MachineContext,
  MachineResponse,
  LlmUsageAccumulator,
  IntentType,
} from '../ai-agent/types/orchestrator.types';
import { createBridge, getToolsForIntent } from './tools';
import { PrismaService } from '../prisma/prisma.service';
import {
  CompiledTenantWorkflow,
  MastraWorkflowCompilerService,
} from './mastra-workflow-compiler.service';
import { MastraMemoryService } from './mastra-memory.service';
import {
  CompiledWorkflowTemplate,
  ToolRegistryService,
  WorkflowNavigatorService,
  WorkflowPromptComposerService,
  WorkflowResolverService,
} from '../workflow-engine';

type QuoteSnapshot = {
  templateId: string | null;
  templateName: string | null;
  quoteDraftId: string | null;
  status: string;
  currentStepKey: string | null;
  currentStepOrder: number;
  totalSteps: number;
  nextQuestion: string | null;
  collectedAnswers: Record<string, unknown>;
};

type DeterministicQuoteTurnResult = {
  finalResponse: string;
  quoteSnapshot: QuoteSnapshot;
  toolCallsMade: string[];
};

type QuoteExecutionPolicy = {
  currentStepKey: string | null;
  currentPhaseKey: string | null;
  inferredStage: string | null;
  inferredTools: string[];
  executionMode: 'DETERMINISTIC' | 'LLM' | 'HYBRID';
  allowedToolNames: string[];
  requiresLlmTurn: boolean;
};

const NO_DRAFT_FALLBACK_MESSAGE =
  'Nossa equipe ira revisar as informacoes que voce nos passou e logo enviara o orcamento. Muito obrigado por enquanto';

type AutoDraftPricing = {
  items: Array<{
    description: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    serviceId?: string;
    priceRuleId?: string;
    metadata?: Prisma.InputJsonValue;
    selectedVariants?: Array<{
      serviceVariantId?: string;
      name: string;
      code?: string | null;
      priceDelta: number;
      metadata?: Prisma.InputJsonValue;
    }>;
  }>;
  subtotal: number;
  displacementFee: number;
  discountTotal: number;
  totalAmount: number;
  appliedRuleCodes: string[];
  optionAdjustments: string[];
};

@Injectable()
export class MastraOrchestratorService {
  private readonly logger = new Logger(MastraOrchestratorService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly toolExecutor: AiToolExecutorService,
    private readonly promptBuilder: AiPromptBuilderService,
    private readonly pipelineManager: PipelineManagerService,
    private readonly profileResolver: BusinessProfileResolver,
    private readonly prisma: PrismaService,
    private readonly workflowCompiler: MastraWorkflowCompilerService,
    private readonly mastraMemory: MastraMemoryService,
    private readonly toolRegistry: ToolRegistryService,
    private readonly workflowResolver: WorkflowResolverService,
    private readonly workflowNavigator: WorkflowNavigatorService,
    private readonly workflowPromptComposer: WorkflowPromptComposerService,
  ) {}

  async process(
    context: MachineContext,
    intent: IntentType,
  ): Promise<MachineResponse> {
    const {
      tenantId,
      clientPhone,
      clientData,
      tenantConfig,
      history,
      state,
      hasUpcoming,
    } = context;

    const messages = history
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content || '',
      }));

    const latestUserMessage =
      [...messages]
        .reverse()
        .find((m) => m.role === 'user')
        ?.content?.trim() || '';

    const workflow =
      await this.workflowCompiler.compileTenantWorkflow(tenantId);

    const workflowSelection = this.workflowResolver.resolve({
      intent,
      latestUserMessage,
      currentWorkflowId: state?.activeWorkflowId || state?.quoteTemplateId,
      workflows: workflow.workflows,
    });

    const activeWorkflow =
      workflowSelection.workflow || (workflow.quoteTemplate as any) || null;

    const quoteExecutionPolicy =
      intent === IntentType.NEW_SALES
        ? await this.resolveQuoteExecutionPolicy(
            tenantId,
            clientPhone,
            activeWorkflow?.id || state?.quoteTemplateId,
            activeWorkflow,
          )
        : null;

    const systemPrompt = await this.buildPromptForIntent(
      intent,
      tenantId,
      clientPhone,
      clientData,
      tenantConfig,
      state,
      hasUpcoming,
      context,
      workflow,
      quoteExecutionPolicy,
      activeWorkflow,
    );

    const bridge = createBridge(this.toolExecutor, tenantId, clientPhone);
    const quoteTools =
      intent === IntentType.NEW_SALES
        ? this.buildQuoteTools(
            tenantId,
            clientPhone,
            activeWorkflow?.id || state?.quoteTemplateId,
            latestUserMessage,
          )
        : {};
    const tools = getToolsForIntent(intent, bridge, {
      extraTools: quoteTools,
      allowedToolNames: quoteExecutionPolicy?.allowedToolNames,
    });

    const toolCallsMade: string[] = [];
    const wrappedTools: Record<string, any> = {};
    for (const [name, tool] of Object.entries(tools)) {
      wrappedTools[name] = {
        ...tool,
        execute: async (input: any, execContext?: any) => {
          toolCallsMade.push(name);
          return (tool as any).execute(input, execContext);
        },
      };
    }
    const startedAt = Date.now();

    if (
      intent === IntentType.NEW_SALES &&
      !quoteExecutionPolicy?.requiresLlmTurn
    ) {
      const deterministicQuoteResult = await this.tryHandleQuoteTurn(
        tenantId,
        clientPhone,
        latestUserMessage,
        activeWorkflow?.id || state?.quoteTemplateId,
      );

      if (deterministicQuoteResult) {
        const elapsed = Date.now() - startedAt;
        this.logger.log(
          `[Mastra] ${intent} | tools: [${deterministicQuoteResult.toolCallsMade.join(', ')}] | deterministic-quote | step:${quoteExecutionPolicy?.currentStepKey || 'n/a'} | ${elapsed}ms`,
        );

        return {
          finalResponse: deterministicQuoteResult.finalResponse,
          updatedState: this.buildUpdatedState(
            state,
            tenantConfig,
            clientData,
            deterministicQuoteResult.quoteSnapshot,
            activeWorkflow,
          ),
          toolCallsMade: deterministicQuoteResult.toolCallsMade,
          usage: this.buildZeroUsage(),
        };
      }
    }

    const modelId =
      this.config.get<string>('MASTRA_LOCAL_MODEL') || 'gemini-2.5-flash';
    const maxSteps = this.config.get<number>('MASTRA_MAX_STEPS') || 5;
    const executionMemory = this.mastraMemory.buildExecutionMemory(
      tenantId,
      clientPhone,
    );

    const agent = new Agent({
      id: `orchestrator-${tenantId}`,
      name: 'OrcamentoBot',
      instructions: systemPrompt,
      model: google(modelId),
      tools: wrappedTools,
      memory: this.mastraMemory.getMemory(),
    });

    try {
      const result = await agent.generate(messages, {
        maxSteps,
        memory: executionMemory,
      });

      const elapsed = Date.now() - startedAt;
      this.logger.log(
        `[Mastra] ${intent} | tools: [${toolCallsMade.join(', ')}] | steps: ${result.steps?.length ?? 0} | ${elapsed}ms`,
      );

      const usage: LlmUsageAccumulator = {
        promptTokens: result.totalUsage?.inputTokens ?? 0,
        completionTokens: result.totalUsage?.outputTokens ?? 0,
        cacheWriteTokens: 0,
        cacheReadTokens: (result.totalUsage as any)?.cachedInputTokens ?? 0,
        totalTokens: result.totalUsage?.totalTokens ?? 0,
        llmCalls: result.steps?.length ?? 1,
      };

      const quoteSnapshot = await this.getQuoteWorkflowStatus(
        tenantId,
        clientPhone,
        activeWorkflow?.id || state?.quoteTemplateId,
      );

      const currentStep = activeWorkflow
        ? this.resolveCurrentQuoteStep(activeWorkflow, quoteSnapshot)
        : null;
      const shouldBlockResponseByApproval =
        this.isApprovalGateStatus(quoteSnapshot.status) &&
        this.isSensitiveQuoteStep(currentStep) &&
        !quoteSnapshot.nextQuestion;

      return {
        finalResponse: shouldBlockResponseByApproval
          ? this.buildApprovalGateMessage(quoteSnapshot.status)
          : quoteSnapshot.status === 'COMPLETED' && !quoteSnapshot.quoteDraftId
            ? this.buildNoDraftFallbackMessage()
            : result.text ||
              'Desculpe, nao consegui processar sua solicitacao. Pode tentar novamente?',
        updatedState: this.buildUpdatedState(
          state,
          tenantConfig,
          clientData,
          quoteSnapshot,
          activeWorkflow,
        ),
        toolCallsMade,
        usage,
      };
    } catch (err: any) {
      if (this.isUpstreamCredentialError(err)) {
        this.logger.error(
          '[Mastra] Upstream credential rejected (400/401/403). Returning controlled fallback response.',
        );

        const quoteSnapshot = await this.getQuoteWorkflowStatus(
          tenantId,
          clientPhone,
          activeWorkflow?.id || state?.quoteTemplateId,
        );

        return {
          finalResponse:
            'Estamos com uma indisponibilidade temporaria no provedor de IA. Por favor, tente novamente em alguns minutos.',
          updatedState: this.buildUpdatedState(
            state,
            tenantConfig,
            clientData,
            quoteSnapshot,
            activeWorkflow,
          ),
          toolCallsMade,
          usage: this.buildZeroUsage(),
        };
      }

      this.logger.error(`[Mastra] Agent failed: ${err.message}`, err.stack);
      throw err;
    }
  }

  async resumeQuoteWorkflowAfterApproval(params: {
    tenantId: string;
    clientPhone: string;
    preferredTemplateId?: string;
  }): Promise<{
    resumeMessage: string | null;
    quoteSnapshot: QuoteSnapshot;
  }> {
    const quoteSnapshot = await this.getQuoteWorkflowStatus(
      params.tenantId,
      params.clientPhone,
      params.preferredTemplateId,
    );

    if (!quoteSnapshot.templateId) {
      return {
        resumeMessage: null,
        quoteSnapshot,
      };
    }

    if (quoteSnapshot.status === 'COMPLETED') {
      return {
        resumeMessage: quoteSnapshot.quoteDraftId
          ? 'Perfeito! Seu orçamento já foi concluído. Se quiser, posso seguir com os próximos passos do atendimento.'
          : this.buildNoDraftFallbackMessage(),
        quoteSnapshot,
      };
    }

    const template = await this.resolveQuoteTemplate(
      params.tenantId,
      params.preferredTemplateId,
    );
    const currentStep = this.resolveCurrentQuoteStep(template, quoteSnapshot);

    if (
      currentStep &&
      this.isApprovalGateStatus(quoteSnapshot.status) &&
      this.isSensitiveQuoteStep(currentStep) &&
      !quoteSnapshot.nextQuestion
    ) {
      return {
        resumeMessage: this.buildApprovalGateMessage(quoteSnapshot.status),
        quoteSnapshot,
      };
    }

    if (currentStep) {
      return {
        resumeMessage: this.formatQuoteStepQuestion(currentStep),
        quoteSnapshot,
      };
    }

    return {
      resumeMessage:
        quoteSnapshot.nextQuestion ||
        'Seu orçamento foi aprovado. Vamos continuar com os próximos dados para concluir o atendimento.',
      quoteSnapshot,
    };
  }

  private async tryHandleQuoteTurn(
    tenantId: string,
    clientPhone: string,
    latestUserMessage: string,
    preferredTemplateId?: string,
  ): Promise<DeterministicQuoteTurnResult | null> {
    const template = await this.resolveQuoteTemplate(
      tenantId,
      preferredTemplateId,
    );
    if (!template) {
      return null;
    }

    const toolCallsMade: string[] = ['quote_get_workflow_status'];
    const currentSnapshot = await this.getQuoteWorkflowStatus(
      tenantId,
      clientPhone,
      template.id,
    );

    if (currentSnapshot.status === 'COMPLETED') {
      return {
        finalResponse: currentSnapshot.quoteDraftId
          ? 'Perfeito! Ja tenho as informacoes do seu orcamento. Posso seguir com o proximo passo do atendimento.'
          : this.buildNoDraftFallbackMessage(),
        quoteSnapshot: currentSnapshot,
        toolCallsMade,
      };
    }

    const currentStep = this.resolveCurrentQuoteStep(template, currentSnapshot);
    if (!currentStep) {
      return {
        finalResponse:
          'Nao consegui identificar a etapa atual do orcamento. Pode repetir sua ultima resposta?',
        quoteSnapshot: currentSnapshot,
        toolCallsMade,
      };
    }

    if (
      this.isApprovalGateStatus(currentSnapshot.status) &&
      this.isSensitiveQuoteStep(currentStep) &&
      !currentSnapshot.nextQuestion
    ) {
      return {
        finalResponse: this.buildApprovalGateMessage(currentSnapshot.status),
        quoteSnapshot: currentSnapshot,
        toolCallsMade,
      };
    }

    const answerValue = latestUserMessage.trim();
    if (
      !answerValue ||
      !this.shouldConsumeAnswerForQuoteStep(currentStep, answerValue)
    ) {
      return {
        finalResponse: this.formatQuoteStepQuestion(currentStep),
        quoteSnapshot: currentSnapshot,
        toolCallsMade,
      };
    }

    const advancedSnapshot = await this.advanceQuoteWorkflow(
      tenantId,
      clientPhone,
      answerValue,
      template.id,
      latestUserMessage,
    );
    toolCallsMade.push('quote_answer_step');

    if (
      this.isApprovalGateStatus(advancedSnapshot.status) &&
      !advancedSnapshot.nextQuestion
    ) {
      return {
        finalResponse: this.buildApprovalGateMessage(advancedSnapshot.status),
        quoteSnapshot: advancedSnapshot,
        toolCallsMade,
      };
    }

    if (advancedSnapshot.status === 'COMPLETED') {
      return {
        finalResponse: advancedSnapshot.quoteDraftId
          ? 'Perfeito! Obrigado pelas informacoes. Vou organizar seu orcamento e seguir com o atendimento.'
          : this.buildNoDraftFallbackMessage(),
        quoteSnapshot: advancedSnapshot,
        toolCallsMade,
      };
    }

    const nextStep = this.resolveCurrentQuoteStep(template, advancedSnapshot);
    return {
      finalResponse: nextStep
        ? this.formatQuoteStepQuestion(nextStep)
        : advancedSnapshot.nextQuestion ||
          'Pode me enviar a proxima informacao para continuar o orcamento?',
      quoteSnapshot: advancedSnapshot,
      toolCallsMade,
    };
  }

  private resolveCurrentQuoteStep(template: any, snapshot: QuoteSnapshot): any {
    if (!template?.steps || !Array.isArray(template.steps)) {
      return null;
    }

    const byKey = snapshot.currentStepKey
      ? template.steps.find((step: any) => step.key === snapshot.currentStepKey)
      : null;

    if (byKey) {
      return byKey;
    }

    const byOrder = template.steps.find(
      (step: any) => step.order === snapshot.currentStepOrder,
    );
    if (byOrder) {
      return byOrder;
    }

    return (
      template.steps[snapshot.currentStepOrder] || template.steps[0] || null
    );
  }

  private shouldConsumeAnswerForQuoteStep(
    step: any,
    answerValue: string,
  ): boolean {
    const trimmed = answerValue.trim();
    if (!trimmed) {
      return false;
    }

    const answerType = String(step?.answerType || 'TEXT').toUpperCase();

    if (answerType === 'CHOICE' || answerType === 'MULTI_CHOICE') {
      return this.matchesQuoteOption(step, trimmed);
    }

    if (answerType === 'NUMBER') {
      return /\d/.test(trimmed);
    }

    if (answerType === 'BOOLEAN') {
      const normalized = this.normalizeForComparison(trimmed);
      return [
        'sim',
        's',
        'nao',
        'n',
        'yes',
        'y',
        'no',
        'true',
        'false',
      ].includes(normalized);
    }

    return true;
  }

  private matchesQuoteOption(step: any, answerValue: string): boolean {
    if (
      !step?.options ||
      !Array.isArray(step.options) ||
      step.options.length === 0
    ) {
      return false;
    }

    const normalizedAnswer = this.normalizeForComparison(answerValue);
    if (!normalizedAnswer) {
      return false;
    }

    const answerTokens = normalizedAnswer.split(' ').filter(Boolean);

    for (const option of step.options) {
      const value = this.normalizeForComparison(String(option?.value || ''));
      const label = this.normalizeForComparison(String(option?.label || ''));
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
        return true;
      }
    }

    return false;
  }

  private formatQuoteStepQuestion(step: any): string {
    const question = String(step?.question || '').trim();
    if (!question) {
      return 'Pode me informar os detalhes para continuar o orcamento?';
    }

    const answerType = String(step?.answerType || '').toUpperCase();
    if (answerType !== 'CHOICE' && answerType !== 'MULTI_CHOICE') {
      return question;
    }

    const options = Array.isArray(step?.options)
      ? step.options
          .map((option: any) =>
            String(option?.label || option?.value || '').trim(),
          )
          .filter(Boolean)
      : [];

    if (options.length === 0) {
      return question;
    }

    return `${question}\n\nOpcoes: ${options.join(', ')}.`;
  }

  private buildUpdatedState(
    state: any,
    tenantConfig: any,
    clientData: any,
    quoteSnapshot: QuoteSnapshot,
    activeWorkflow?: CompiledWorkflowTemplate | null,
  ) {
    const mutableState = {
      ...(state || {}),
    };

    const phaseContext = this.workflowNavigator.resolvePhaseContext(
      activeWorkflow || null,
      {
        templateId: quoteSnapshot.templateId,
        currentStepKey: quoteSnapshot.currentStepKey,
        currentStepOrder: quoteSnapshot.currentStepOrder,
        status: quoteSnapshot.status,
      },
    );

    const workflowEngineEnabled =
      (this.config.get<string>('WORKFLOW_ENGINE_ENABLED') || 'true') !==
      'false';

    const fallbackStage = phaseContext.currentPhase
      ? this.workflowNavigator.resolveLegacyPipelineState(
          phaseContext.currentPhase.key,
        )
      : mutableState.pipelineState || 'GATHERING';

    const profile = this.profileResolver.resolve(tenantConfig);
    const evaluatedStage = workflowEngineEnabled
      ? fallbackStage
      : this.pipelineManager.evaluate(
          tenantConfig?.aiConfig,
          clientData,
          mutableState,
          (mutableState.pipelineState || 'GATHERING') as any,
          tenantConfig,
          profile,
        );

    return {
      ...mutableState,
      pipelineState: evaluatedStage,
      activeWorkflowId: activeWorkflow?.id || quoteSnapshot.templateId,
      workflowPhaseKey: phaseContext.currentPhase?.key || null,
      quoteTemplateId: quoteSnapshot.templateId,
      quoteDraftId: quoteSnapshot.quoteDraftId,
      quoteStepKey: quoteSnapshot.currentStepKey,
      quoteStepOrder: quoteSnapshot.currentStepOrder,
      quoteStatus: quoteSnapshot.status,
      quoteCollectedAnswers: quoteSnapshot.collectedAnswers,
    };
  }

  private buildZeroUsage(): LlmUsageAccumulator {
    return {
      promptTokens: 0,
      completionTokens: 0,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      totalTokens: 0,
      llmCalls: 0,
    };
  }

  private isUpstreamCredentialError(err: any): boolean {
    const statusCode = err?.statusCode;
    const message = String(err?.message || '').toLowerCase();
    const responseBody = String(err?.responseBody || '').toLowerCase();

    if (statusCode === 401 || statusCode === 403 || statusCode === 400) {
      if (
        message.includes('api key') ||
        responseBody.includes('api_key_invalid')
      ) {
        return true;
      }

      if (
        message.includes('permission_denied') ||
        message.includes('invalid_argument') ||
        message.includes('api key not found')
      ) {
        return true;
      }
    }

    return false;
  }

  private async resolveQuoteExecutionPolicy(
    tenantId: string,
    clientPhone: string,
    preferredTemplateId: string | undefined,
    activeWorkflow: CompiledWorkflowTemplate | null,
  ): Promise<QuoteExecutionPolicy> {
    if (!activeWorkflow?.steps?.length) {
      return {
        currentStepKey: null,
        currentPhaseKey: null,
        inferredStage: null,
        inferredTools: [],
        executionMode: 'DETERMINISTIC',
        allowedToolNames: [],
        requiresLlmTurn: false,
      };
    }

    const snapshot = await this.getQuoteWorkflowStatus(
      tenantId,
      clientPhone,
      preferredTemplateId,
    );

    const currentStep = snapshot.currentStepKey
      ? activeWorkflow.steps.find(
          (step) => step.key === snapshot.currentStepKey,
        )
      : activeWorkflow.steps.find(
          (step) => step.order === snapshot.currentStepOrder,
        ) ||
        activeWorkflow.steps[0] ||
        null;

    const currentPhase = currentStep
      ? activeWorkflow.phases.find(
          (phase) => phase.key === currentStep.phaseKey,
        )
      : null;

    const executionMode = this.workflowNavigator.resolveExecutionMode(
      currentStep || null,
    );
    const inferredTools = currentStep?.suggestedTools || [];
    const requiresLlmTurn = executionMode === 'LLM';

    const allowedToolNames = this.toolRegistry.composeWorkflowAllowedTools({
      intent: IntentType.NEW_SALES,
      phaseTools: currentPhase?.availableTools || [],
      stepTools: inferredTools,
    });

    if (!requiresLlmTurn) {
      return {
        currentStepKey: currentStep?.key || snapshot.currentStepKey || null,
        currentPhaseKey: currentPhase?.key || currentStep?.phaseKey || null,
        inferredStage: currentStep?.inferredStage || null,
        inferredTools,
        executionMode,
        allowedToolNames,
        requiresLlmTurn: false,
      };
    }

    return {
      currentStepKey: currentStep?.key || snapshot.currentStepKey || null,
      currentPhaseKey: currentPhase?.key || currentStep?.phaseKey || null,
      inferredStage: currentStep?.inferredStage || null,
      inferredTools,
      executionMode,
      allowedToolNames,
      requiresLlmTurn: true,
    };
  }

  private buildQuoteToolPolicyPrompt(
    quoteExecutionPolicy: QuoteExecutionPolicy | null | undefined,
  ): string {
    if (!quoteExecutionPolicy?.requiresLlmTurn) {
      return '';
    }

    const lines: string[] = [];
    lines.push('[WORKFLOW_TOOL_POLICY_RUNTIME]');
    lines.push(
      `Step atual: ${quoteExecutionPolicy.currentStepKey || 'desconhecido'} (${quoteExecutionPolicy.inferredStage || 'GENERIC'})`,
    );
    lines.push(`Fase atual: ${quoteExecutionPolicy.currentPhaseKey || 'n/a'}`);
    lines.push(`Modo de execução: ${quoteExecutionPolicy.executionMode}`);
    lines.push(
      `Ferramentas disponibilizadas automaticamente para esta etapa: ${quoteExecutionPolicy.allowedToolNames.join(', ')}`,
    );
    lines.push(
      'Nao tente usar ferramentas fora da lista disponibilizada para o step atual.',
    );

    return lines.join('\n');
  }

  private async buildPromptForIntent(
    intent: IntentType,
    tenantId: string,
    clientPhone: string,
    clientData: any,
    tenantConfig: any,
    state: any,
    hasUpcoming: boolean,
    context: MachineContext,
    workflow: CompiledTenantWorkflow,
    quoteExecutionPolicy?: QuoteExecutionPolicy | null,
    activeWorkflow?: CompiledWorkflowTemplate | null,
  ): Promise<string> {
    let basePrompt = '';

    switch (intent) {
      case IntentType.NEW_SALES: {
        const availProfs = await this.getActiveProfessionals(
          tenantId,
          state?.selectedServiceIds,
        );
        const profCount = availProfs.length || 1;
        const stageForPrompt = quoteExecutionPolicy?.currentPhaseKey
          ? this.workflowNavigator.resolveLegacyPipelineState(
              quoteExecutionPolicy.currentPhaseKey,
            )
          : state?.pipelineState || 'GATHERING';
        basePrompt = await this.promptBuilder.buildSystemPrompt(
          tenantId,
          clientPhone,
          state,
          clientData,
          stageForPrompt as any,
          profCount,
          availProfs,
        );
        break;
      }

      case IntentType.MANAGE_APPOINTMENT: {
        const upcoming = await this.prisma.appointment.findMany({
          where: {
            tenantId,
            client: { phone: clientPhone },
            status: { in: ['SCHEDULED', 'CONFIRMED'] },
            startAt: { gte: new Date() },
          },
          include: {
            professional: { select: { name: true } },
            services: {
              include: { service: { select: { name: true } } },
            },
          },
          orderBy: { startAt: 'asc' },
          take: 10,
        });
        basePrompt = await this.promptBuilder.buildManagementPrompt(
          tenantId,
          clientPhone,
          clientData,
          upcoming,
          state,
        );
        break;
      }

      case IntentType.FAQ_SUPPORT: {
        const nextAppt = hasUpcoming
          ? await this.prisma.appointment.findFirst({
              where: {
                tenantId,
                client: { phone: clientPhone },
                status: { in: ['SCHEDULED', 'CONFIRMED'] },
                startAt: { gte: new Date() },
              },
              include: {
                professional: { select: { name: true } },
                services: {
                  include: { service: { select: { name: true } } },
                },
              },
              orderBy: { startAt: 'asc' },
            })
          : null;
        basePrompt = await this.promptBuilder.buildFaqPrompt(
          tenantId,
          clientPhone,
          clientData,
          hasUpcoming,
          nextAppt,
          state,
        );
        break;
      }

      case IntentType.ADMIN_COMMAND: {
        const profId = context.professionalId;
        if (!profId) {
          basePrompt = 'Voce e um assistente administrativo.';
          break;
        }
        const prof = await this.prisma.professional.findUnique({
          where: { id: profId },
          select: { name: true },
        });
        basePrompt = await this.promptBuilder.buildAdminPrompt(
          tenantId,
          profId,
          prof?.name || 'Profissional',
          tenantConfig,
          state,
        );
        break;
      }

      default:
        basePrompt = await this.promptBuilder.buildFaqPrompt(
          tenantId,
          clientPhone,
          clientData,
          hasUpcoming,
          null,
          state,
        );
        break;
    }

    const workflowPrompt = this.workflowCompiler.buildWorkflowPrompt(workflow);
    const policyPrompt = this.buildQuoteToolPolicyPrompt(quoteExecutionPolicy);
    const promptWithWorkflowContext = policyPrompt
      ? `${basePrompt}\n\n${workflowPrompt}\n\n${policyPrompt}`
      : `${basePrompt}\n\n${workflowPrompt}`;

    return this.workflowPromptComposer.compose({
      basePrompt: promptWithWorkflowContext,
      activeWorkflow: activeWorkflow || null,
      activePhaseKey: quoteExecutionPolicy?.currentPhaseKey,
      allowedTools: quoteExecutionPolicy?.allowedToolNames,
      inferredTools: quoteExecutionPolicy?.inferredTools,
    });
  }

  private buildQuoteTools(
    tenantId: string,
    clientPhone: string,
    preferredTemplateId?: string,
    latestUserMessage?: string,
  ): Record<string, any> {
    return {
      quote_get_workflow_status: createTool({
        id: 'quote_get_workflow_status',
        description:
          'Retorna o estado atual do workflow de orcamento configurado no banco para este cliente.',
        inputSchema: z.object({
          templateId: z
            .string()
            .uuid()
            .optional()
            .describe('Template de fluxo de orcamento especifico (opcional).'),
        }),
        execute: async (input) =>
          this.getQuoteWorkflowStatus(
            tenantId,
            clientPhone,
            input.templateId || preferredTemplateId,
          ),
      }),

      quote_answer_step: createTool({
        id: 'quote_answer_step',
        description:
          'Avanca uma etapa do workflow de orcamento com a resposta do cliente.',
        inputSchema: z.object({
          answerValue: z
            .string()
            .min(1)
            .describe('Resposta do cliente para a pergunta atual.'),
          rawUserMessage: z
            .string()
            .min(1)
            .optional()
            .describe(
              'Mensagem bruta mais recente do cliente (opcional, usada para inferencia contextual).',
            ),
          templateId: z
            .string()
            .uuid()
            .optional()
            .describe('Template de fluxo de orcamento especifico (opcional).'),
        }),
        execute: async (input) =>
          this.advanceQuoteWorkflow(
            tenantId,
            clientPhone,
            input.answerValue,
            input.templateId || preferredTemplateId,
            input.rawUserMessage || latestUserMessage || input.answerValue,
          ),
      }),

      quote_reset_workflow: createTool({
        id: 'quote_reset_workflow',
        description:
          'Reinicia o estado da conversa de orcamento para o primeiro passo do template ativo.',
        inputSchema: z.object({
          templateId: z
            .string()
            .uuid()
            .optional()
            .describe('Template de fluxo de orcamento especifico (opcional).'),
        }),
        execute: async (input) =>
          this.resetQuoteWorkflow(
            tenantId,
            clientPhone,
            input.templateId || preferredTemplateId,
          ),
      }),
    };
  }

  private async getQuoteWorkflowStatus(
    tenantId: string,
    clientPhone: string,
    preferredTemplateId?: string,
  ): Promise<QuoteSnapshot> {
    const template = await this.resolveQuoteTemplate(
      tenantId,
      preferredTemplateId,
    );
    if (!template) {
      return {
        templateId: null,
        templateName: null,
        quoteDraftId: null,
        status: 'DISABLED',
        currentStepKey: null,
        currentStepOrder: 0,
        totalSteps: 0,
        nextQuestion: null,
        collectedAnswers: {},
      };
    }

    const conversation = await this.prisma.conversation.findUnique({
      where: {
        tenantId_clientPhone: {
          tenantId,
          clientPhone,
        },
      },
      select: { id: true },
    });

    const state = conversation
      ? await this.prisma.quoteConversationState.findUnique({
          where: {
            conversationId: conversation.id,
          },
        })
      : null;

    const quoteDraftId = state
      ? await this.ensureQuoteDraftForCompletedState(tenantId, template, state)
      : null;

    const stepOrder = state?.currentStepOrder ?? 0;
    const currentStepByKey = state?.currentStepKey
      ? template.steps.find((step) => step.key === state.currentStepKey)
      : null;
    const currentStep = currentStepByKey || template.steps[stepOrder] || null;
    const blockedSensitiveStepStatus = state
      ? await this.resolveSensitiveStepGateStatusForSnapshot(
          tenantId,
          state,
          currentStep,
        )
      : null;
    const effectiveStatus =
      blockedSensitiveStepStatus || state?.status || 'IN_PROGRESS';

    return {
      templateId: template.id,
      templateName: template.name,
      quoteDraftId: quoteDraftId || state?.quoteDraftId || null,
      status: effectiveStatus,
      currentStepKey: state?.currentStepKey || currentStep?.key || null,
      currentStepOrder: currentStep?.order ?? stepOrder,
      totalSteps: template.steps.length,
      nextQuestion:
        effectiveStatus === 'COMPLETED' || blockedSensitiveStepStatus
          ? null
          : currentStep?.question || null,
      collectedAnswers: this.toPlainObject(state?.collectedAnswers),
    };
  }

  private async advanceQuoteWorkflow(
    tenantId: string,
    clientPhone: string,
    answerValue: string,
    preferredTemplateId?: string,
    rawInboundMessage?: string,
  ): Promise<QuoteSnapshot> {
    const template = await this.resolveQuoteTemplate(
      tenantId,
      preferredTemplateId,
    );
    if (!template) {
      return {
        templateId: null,
        templateName: null,
        quoteDraftId: null,
        status: 'DISABLED',
        currentStepKey: null,
        currentStepOrder: 0,
        totalSteps: 0,
        nextQuestion: null,
        collectedAnswers: {},
      };
    }

    const actor = await this.resolveQuoteActor(tenantId, clientPhone);

    const state = await this.prisma.quoteConversationState.upsert({
      where: {
        conversationId: actor.conversationId,
      },
      create: {
        tenantId,
        clientId: actor.clientId,
        conversationId: actor.conversationId,
        templateId: template.id,
        quoteDraftId: null,
        currentStepKey: template.steps[0]?.key || null,
        currentStepOrder: template.steps[0]?.order || 0,
        collectedAnswers: this.toInputJson({}),
        status: 'IN_PROGRESS',
        lastIntent: 'BUDGET',
      },
      update: {
        templateId: template.id,
      },
    });

    const collectedAnswers = this.toPlainObject(state.collectedAnswers);
    const rawTurnAnswer = String(rawInboundMessage || answerValue || '').trim();
    const normalizedTurnAnswer = String(answerValue || '').trim();

    const currentStep = state.currentStepKey
      ? template.steps.find((step) => step.key === state.currentStepKey)
      : template.steps[state.currentStepOrder ?? 0] ||
        template.steps[0] ||
        null;

    let nextOrder = state.currentStepOrder ?? template.steps[0]?.order ?? 0;
    let nextStepKey = currentStep?.key || null;

    if (currentStep && normalizedTurnAnswer) {
      const normalizedCurrentAnswer = this.normalizeCollectedAnswerForStep(
        currentStep,
        normalizedTurnAnswer,
      );
      collectedAnswers[currentStep.key] = normalizedCurrentAnswer;

      await this.syncClientPersonalDataFromStep(
        tenantId,
        actor.clientId,
        currentStep,
        normalizedCurrentAnswer,
      );

      if (this.countCollectedAnswers(collectedAnswers) <= 2) {
        this.applyImplicitAnswersFromInitialMessage(
          template.steps,
          rawTurnAnswer || normalizedTurnAnswer,
          collectedAnswers,
          currentStep.key,
        );
      }

      const branchNextStepKey = this.resolveGraphTransition(
        currentStep,
        normalizedCurrentAnswer || normalizedTurnAnswer,
        template.steps,
      );
      const requestedNextStepKey = branchNextStepKey;

      if (requestedNextStepKey) {
        const requestedNextStep = template.steps.find(
          (step) => step.key === requestedNextStepKey,
        );

        if (requestedNextStep) {
          nextStepKey = requestedNextStep.key;
          nextOrder = requestedNextStep.order;
        } else {
          nextStepKey = null;
          nextOrder = template.steps.length;
        }
      } else {
        const currentIndex = template.steps.findIndex(
          (step) => step.key === currentStep.key,
        );
        const sequentialNextStep =
          currentIndex >= 0 ? template.steps[currentIndex + 1] : null;

        if (sequentialNextStep) {
          nextStepKey = sequentialNextStep.key;
          nextOrder = sequentialNextStep.order;
        } else {
          nextStepKey = null;
          nextOrder = template.steps.length;
        }
      }
    }

    const nextPendingStep = this.resolveNextUnansweredStep(
      template.steps,
      nextStepKey,
      collectedAnswers,
    );

    if (nextPendingStep) {
      nextStepKey = nextPendingStep.key;
      nextOrder = nextPendingStep.order;
    } else {
      nextStepKey = null;
      nextOrder = template.steps.length;
    }

    let gateBlocked = false;
    let conversationStatus: 'WAITING_CUSTOMER' | 'WAITING_HUMAN' =
      'WAITING_CUSTOMER';
    let quoteDraftIdForState = state.quoteDraftId;

    if (nextPendingStep) {
      const gateResult = await this.resolveSensitiveStepGate(
        tenantId,
        template,
        state,
        nextPendingStep,
        collectedAnswers,
      );

      quoteDraftIdForState = gateResult.quoteDraftId || quoteDraftIdForState;
      gateBlocked = gateResult.blocked;
      if (gateBlocked) {
        conversationStatus = gateResult.conversationStatus;
      }
    }

    const completed = !nextStepKey && !gateBlocked;

    const updated = await this.prisma.quoteConversationState.update({
      where: { id: state.id },
      data: {
        currentStepOrder: nextOrder,
        currentStepKey: nextStepKey,
        quoteDraftId: quoteDraftIdForState,
        collectedAnswers: this.toInputJson(collectedAnswers),
        status: completed ? 'COMPLETED' : conversationStatus,
      },
    });

    const quoteDraftId = completed
      ? await this.ensureQuoteDraftForCompletedState(
          tenantId,
          template,
          updated,
        )
      : updated.quoteDraftId;

    return {
      templateId: template.id,
      templateName: template.name,
      quoteDraftId: quoteDraftId || updated.quoteDraftId || null,
      status: updated.status,
      currentStepKey: updated.currentStepKey,
      currentStepOrder: updated.currentStepOrder,
      totalSteps: template.steps.length,
      nextQuestion:
        completed || gateBlocked
          ? null
          : template.steps.find((step) => step.key === updated.currentStepKey)
              ?.question || null,
      collectedAnswers: this.toPlainObject(updated.collectedAnswers),
    };
  }

  private async resetQuoteWorkflow(
    tenantId: string,
    clientPhone: string,
    preferredTemplateId?: string,
  ): Promise<QuoteSnapshot> {
    const template = await this.resolveQuoteTemplate(
      tenantId,
      preferredTemplateId,
    );
    if (!template) {
      return {
        templateId: null,
        templateName: null,
        quoteDraftId: null,
        status: 'DISABLED',
        currentStepKey: null,
        currentStepOrder: 0,
        totalSteps: 0,
        nextQuestion: null,
        collectedAnswers: {},
      };
    }

    const actor = await this.resolveQuoteActor(tenantId, clientPhone);

    const state = await this.prisma.quoteConversationState.upsert({
      where: {
        conversationId: actor.conversationId,
      },
      create: {
        tenantId,
        clientId: actor.clientId,
        conversationId: actor.conversationId,
        templateId: template.id,
        quoteDraftId: null,
        currentStepKey: template.steps[0]?.key || null,
        currentStepOrder: template.steps[0]?.order || 0,
        collectedAnswers: this.toInputJson({}),
        status: 'IN_PROGRESS',
        lastIntent: 'BUDGET',
      },
      update: {
        templateId: template.id,
        quoteDraftId: null,
        currentStepKey: template.steps[0]?.key || null,
        currentStepOrder: template.steps[0]?.order || 0,
        collectedAnswers: this.toInputJson({}),
        status: 'IN_PROGRESS',
      },
    });

    return {
      templateId: template.id,
      templateName: template.name,
      quoteDraftId: state.quoteDraftId,
      status: state.status,
      currentStepKey: state.currentStepKey,
      currentStepOrder: state.currentStepOrder,
      totalSteps: template.steps.length,
      nextQuestion: template.steps[0]?.question || null,
      collectedAnswers: this.toPlainObject(state.collectedAnswers),
    };
  }

  private async resolveQuoteTemplate(
    tenantId: string,
    preferredTemplateId?: string,
  ) {
    const where = preferredTemplateId
      ? { tenantId, id: preferredTemplateId, isActive: true }
      : { tenantId, isActive: true };

    return this.prisma.quoteFlowTemplate.findFirst({
      where,
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      include: {
        steps: {
          include: {
            options: {
              orderBy: { order: 'asc' },
            },
          },
          orderBy: { order: 'asc' },
        },
      },
    });
  }

  private async ensureQuoteDraftForCompletedState(
    tenantId: string,
    template: {
      id: string;
      name: string;
      steps?: Array<{
        key: string;
        title?: string | null;
        question?: string | null;
        options?: Array<{
          serviceVariantId?: string | null;
          value?: string | null;
          label?: string | null;
          priceDelta?: unknown;
          metadata?: Prisma.JsonValue | null;
        }>;
      }>;
    },
    state: {
      id: string;
      status: string;
      clientId: string;
      conversationId: string;
      quoteDraftId: string | null;
      collectedAnswers: Prisma.JsonValue;
    },
  ): Promise<string | null> {
    if (state.status !== 'COMPLETED') {
      return state.quoteDraftId;
    }

    if (state.quoteDraftId) {
      return state.quoteDraftId;
    }

    const existingDraft = await this.prisma.quoteDraft.findFirst({
      where: {
        tenantId,
        conversationId: state.conversationId,
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });

    if (existingDraft) {
      await this.prisma.quoteConversationState.update({
        where: { id: state.id },
        data: { quoteDraftId: existingDraft.id },
      });
      return existingDraft.id;
    }

    const collectedAnswers = this.toPlainObject(state.collectedAnswers);
    const pricing = await this.buildAutoDraftPricing(
      tenantId,
      template,
      collectedAnswers,
    );

    const draft = await this.prisma.quoteDraft.create({
      data: {
        tenantId,
        clientId: state.clientId,
        conversationId: state.conversationId,
        templateId: template.id,
        status: 'NEEDS_REVIEW',
        summary: this.buildAutoDraftSummary(
          template,
          collectedAnswers,
          pricing,
        ),
        subtotal: pricing.subtotal,
        displacementFee: pricing.displacementFee,
        discountTotal: pricing.discountTotal,
        totalAmount: pricing.totalAmount,
        items:
          pricing.items.length > 0
            ? {
                create: pricing.items.map((item) => ({
                  description: item.description,
                  quantity: item.quantity,
                  unitPrice: item.unitPrice,
                  lineTotal: item.lineTotal,
                  serviceId: item.serviceId,
                  priceRuleId: item.priceRuleId,
                  metadata: item.metadata,
                  selectedVariants:
                    item.selectedVariants && item.selectedVariants.length > 0
                      ? {
                          create: item.selectedVariants.map((variant) => ({
                            serviceVariantId: variant.serviceVariantId,
                            name: variant.name,
                            code: variant.code ?? undefined,
                            priceDelta: variant.priceDelta,
                            metadata: variant.metadata,
                          })),
                        }
                      : undefined,
                })),
              }
            : undefined,
        assumptions: this.toInputJson({
          source: 'QUOTE_WORKFLOW_AUTO_DRAFT',
          generatedBy: 'mastra-orchestrator',
          collectedAnswers,
          priceComposition: {
            subtotal: pricing.subtotal,
            displacementFee: pricing.displacementFee,
            discountTotal: pricing.discountTotal,
            totalAmount: pricing.totalAmount,
            optionAdjustments: pricing.optionAdjustments,
            appliedRuleCodes: pricing.appliedRuleCodes,
            generatedItems: pricing.items.length,
          },
        }),
        requiresHumanReview: true,
      },
      select: { id: true },
    });

    await this.prisma.quoteConversationState.update({
      where: { id: state.id },
      data: { quoteDraftId: draft.id },
    });

    return draft.id;
  }

  private buildAutoDraftSummary(
    template: {
      name: string;
      steps?: Array<{
        key: string;
        title?: string | null;
        question?: string | null;
      }>;
    },
    collectedAnswers: Record<string, unknown>,
    pricing: AutoDraftPricing,
  ): string {
    const templateName = String(template.name || 'Roteiro').trim() || 'Roteiro';
    const labelByKey = new Map<string, string>(
      (Array.isArray(template.steps) ? template.steps : [])
        .filter(
          (step) => typeof step.key === 'string' && step.key.trim().length > 0,
        )
        .map((step) => [step.key, this.resolveStepDisplayLabel(step)]),
    );

    const entries = Object.entries(collectedAnswers).filter(([, value]) => {
      return this.hasMeaningfulAnswer(value);
    });

    const requestedService = this.detectRequestedServiceFromAnswers(
      entries,
      labelByKey,
    );

    const lines = entries.map(
      ([key, value], index) =>
        `${index + 1}. ${labelByKey.get(key) || this.humanizeFieldKeyForSummary(key)}: ${this.toReadableAnswerValue(value)}`,
    );

    const hasPricing =
      pricing.totalAmount > 0 ||
      pricing.items.length > 0 ||
      pricing.discountTotal > 0 ||
      pricing.displacementFee > 0;

    const pricingLines = hasPricing
      ? [
          `Subtotal estimado: ${this.formatAutoDraftMoney(pricing.subtotal)}`,
          `Taxa de deslocamento: ${this.formatAutoDraftMoney(pricing.displacementFee)}`,
          `Descontos: ${this.formatAutoDraftMoney(pricing.discountTotal)}`,
          `Total estimado: ${this.formatAutoDraftMoney(pricing.totalAmount)}`,
        ]
      : ['Composição de preço pendente de definição manual.'];

    return [
      `Pré-orçamento automático (${templateName}) aguardando revisão da equipe.`,
      ...(requestedService
        ? [`Serviço solicitado: ${requestedService}`, '']
        : []),
      'Respostas coletadas no fluxo:',
      ...(lines.length > 0 ? lines : ['Nenhuma resposta válida foi coletada.']),
      '',
      'Composição de preço:',
      ...pricingLines,
    ].join('\n');
  }

  private resolveStepDisplayLabel(step: {
    key: string;
    title?: string | null;
    question?: string | null;
  }): string {
    const title = String(step.title || '').trim();
    if (title) {
      return title;
    }

    const question = String(step.question || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (question) {
      return question.replace(/[?]+$/, '').trim();
    }

    return this.humanizeFieldKeyForSummary(step.key);
  }

  private humanizeFieldKeyForSummary(key: string): string {
    const cleaned = String(key || '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) {
      return 'Resposta';
    }

    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  private toReadableAnswerValue(value: unknown): string {
    const raw = String(value ?? '').trim();
    if (!raw) {
      return '-';
    }

    return raw.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  private detectRequestedServiceFromAnswers(
    entries: Array<[string, unknown]>,
    labelByKey: Map<string, string>,
  ): string | null {
    const explicitServicePattern = /(servico|service|tipo servico|atendimento)/;

    for (const [key, value] of entries) {
      const rawValue = this.toReadableAnswerValue(value);
      if (!rawValue || rawValue === '-') {
        continue;
      }

      const normalizedKey = this.normalizeForComparison(key);
      const normalizedLabel = this.normalizeForComparison(
        labelByKey.get(key) || '',
      );

      if (
        explicitServicePattern.test(normalizedKey) ||
        explicitServicePattern.test(normalizedLabel)
      ) {
        return rawValue;
      }
    }

    const serviceValuePattern =
      /\b(instalacao|manutencao|limpeza|reparo|conserto|visita tecnica|levantamento|orcamento)\b/;

    for (const [, value] of entries) {
      const rawValue = this.toReadableAnswerValue(value);
      if (!rawValue || rawValue === '-') {
        continue;
      }

      const normalizedValue = this.normalizeForComparison(rawValue);
      if (serviceValuePattern.test(normalizedValue)) {
        return rawValue;
      }
    }

    return null;
  }

  private formatAutoDraftMoney(value: number): string {
    const normalized = this.normalizeMoney(value);
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(normalized);
  }

  private async buildAutoDraftPricing(
    tenantId: string,
    template: {
      steps?: Array<{
        key: string;
        title?: string | null;
        question?: string | null;
        options?: Array<{
          serviceVariantId?: string | null;
          value?: string | null;
          label?: string | null;
          priceDelta?: unknown;
          metadata?: Prisma.JsonValue | null;
        }>;
      }>;
    },
    collectedAnswers: Record<string, unknown>,
  ): Promise<AutoDraftPricing> {
    const items: AutoDraftPricing['items'] = [];
    const optionAdjustments: string[] = [];
    const appliedRuleCodes: string[] = [];
    const selectedServiceVariantIds = new Set<string>();
    let displacementFee = 0;
    let discountTotal = 0;

    const pushItem = (
      description: string,
      amount: number,
      metadata?: Record<string, unknown>,
      priceRuleId?: string,
      serviceId?: string,
      selectedVariants?: AutoDraftPricing['items'][number]['selectedVariants'],
    ) => {
      const normalizedAmount = this.normalizeMoney(amount);
      if (normalizedAmount <= 0) {
        return;
      }

      items.push({
        description,
        quantity: 1,
        unitPrice: normalizedAmount,
        lineTotal: normalizedAmount,
        ...(serviceId ? { serviceId } : {}),
        ...(priceRuleId ? { priceRuleId } : {}),
        ...(selectedVariants ? { selectedVariants } : {}),
        ...(metadata ? { metadata: this.toInputJson(metadata) } : {}),
      });
    };

    const steps = Array.isArray(template.steps) ? template.steps : [];
    for (const step of steps) {
      const answerRaw = collectedAnswers[step.key];
      if (answerRaw === null || answerRaw === undefined) {
        continue;
      }

      const answerValue = String(answerRaw).trim();
      if (!answerValue) {
        continue;
      }

      const matchedOption = this.findMatchingOptionWithPriceDelta(
        step.options,
        answerValue,
      );
      if (!matchedOption) {
        continue;
      }

      const stepLabel = String(step.title || step.question || step.key).trim();
      const optionLabel = String(
        matchedOption.label || matchedOption.value || answerValue,
      ).trim();

      if (matchedOption.serviceVariantId) {
        selectedServiceVariantIds.add(matchedOption.serviceVariantId);
        optionAdjustments.push(
          `${step.key}:${optionLabel}=VARIANT:${matchedOption.serviceVariantId}`,
        );
        continue;
      }

      const delta = this.normalizeMoney(Number(matchedOption.priceDelta ?? 0));
      if (!delta) {
        continue;
      }

      optionAdjustments.push(`${step.key}:${optionLabel}=${delta.toFixed(2)}`);

      if (delta > 0) {
        pushItem(`${stepLabel} - ${optionLabel}`, delta, {
          source: 'QUOTE_STEP_OPTION_PRICE_DELTA',
          stepKey: step.key,
          optionValue: matchedOption.value || null,
        });
      } else {
        discountTotal = this.normalizeMoney(discountTotal + Math.abs(delta));
      }
    }

    if (selectedServiceVariantIds.size > 0) {
      const selectedVariants = await this.prisma.serviceVariant.findMany({
        where: {
          tenantId,
          id: { in: Array.from(selectedServiceVariantIds) },
          isActive: true,
          service: {
            deletedAt: null,
          },
        },
        select: {
          id: true,
          name: true,
          code: true,
          priceDelta: true,
          metadata: true,
          serviceId: true,
          service: {
            select: {
              id: true,
              name: true,
              price: true,
            },
          },
        },
      });

      if (selectedVariants.length !== selectedServiceVariantIds.size) {
        const foundIds = new Set(selectedVariants.map((variant) => variant.id));
        const missingIds = Array.from(selectedServiceVariantIds).filter(
          (variantId) => !foundIds.has(variantId),
        );
        this.logger.warn(
          `Variantes configuradas no workflow não encontradas para auto-draft: ${missingIds.join(', ')}`,
        );
      }

      const variantsByService = new Map<string, typeof selectedVariants>();
      for (const variant of selectedVariants) {
        const current = variantsByService.get(variant.serviceId) || [];
        current.push(variant);
        variantsByService.set(variant.serviceId, current);
      }

      for (const [serviceId, variants] of variantsByService.entries()) {
        const service = variants[0]?.service;
        if (!service) {
          continue;
        }

        const baseServicePrice = this.normalizeMoney(
          Number(service.price ?? 0),
        );
        const variantDeltaTotal = this.normalizeMoney(
          variants.reduce(
            (sum, variant) => sum + Number(variant.priceDelta ?? 0),
            0,
          ),
        );
        const composedUnitPrice = this.normalizeMoney(
          baseServicePrice + variantDeltaTotal,
        );

        if (composedUnitPrice <= 0) {
          continue;
        }

        pushItem(
          service.name,
          composedUnitPrice,
          {
            source: 'QUOTE_SERVICE_BASE_PLUS_VARIANTS',
            serviceId,
            baseServicePrice,
            variantDeltaTotal,
            selectedVariantIds: variants.map((variant) => variant.id),
          },
          undefined,
          serviceId,
          variants.map((variant) => {
            const variantMetadata = this.toPlainObject(variant.metadata);
            return {
              serviceVariantId: variant.id,
              name: variant.name,
              code: variant.code,
              priceDelta: this.normalizeMoney(Number(variant.priceDelta ?? 0)),
              ...(Object.keys(variantMetadata).length > 0
                ? { metadata: this.toInputJson(variantMetadata) }
                : {}),
            };
          }),
        );
      }
    }

    const globalRules = await this.prisma.quotePriceRule.findMany({
      where: {
        tenantId,
        isActive: true,
        scope: 'GLOBAL',
      },
      select: {
        id: true,
        code: true,
        name: true,
        ruleType: true,
        unitPrice: true,
        fixedAmount: true,
        multiplier: true,
        metadata: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    for (const rule of globalRules) {
      if (!this.shouldApplyGlobalRule(rule.metadata, collectedAnswers)) {
        continue;
      }

      const ruleName = String(rule.name || rule.code || 'Regra').trim();
      const code = String(rule.code || '').trim();
      const subtotalNow = this.normalizeMoney(
        items.reduce((sum, item) => sum + item.lineTotal, 0),
      );

      if (rule.ruleType === 'UNIT_PRICE') {
        const amount = this.normalizeMoney(Number(rule.unitPrice ?? 0));
        if (amount > 0) {
          pushItem(
            ruleName,
            amount,
            { source: 'QUOTE_GLOBAL_RULE', code },
            rule.id,
          );
          appliedRuleCodes.push(code || rule.id);
        }
        continue;
      }

      if (rule.ruleType === 'FIXED_FEE') {
        const amount = this.normalizeMoney(Number(rule.fixedAmount ?? 0));
        if (amount > 0) {
          const displacementLike = /desloc|frete|visita/i.test(
            `${rule.code} ${rule.name}`,
          );

          if (displacementLike) {
            displacementFee = this.normalizeMoney(displacementFee + amount);
          } else {
            pushItem(
              ruleName,
              amount,
              { source: 'QUOTE_GLOBAL_RULE', code },
              rule.id,
            );
          }

          appliedRuleCodes.push(code || rule.id);
        }
        continue;
      }

      if (rule.ruleType === 'PERCENT_SURCHARGE') {
        const pct = Number(rule.multiplier ?? 0);
        if (pct > 0 && subtotalNow > 0) {
          const amount = this.normalizeMoney((subtotalNow * pct) / 100);
          if (amount > 0) {
            pushItem(
              `${ruleName} (+${pct}%)`,
              amount,
              { source: 'QUOTE_GLOBAL_RULE', code, percent: pct },
              rule.id,
            );
            appliedRuleCodes.push(code || rule.id);
          }
        }
        continue;
      }

      if (rule.ruleType === 'PERCENT_DISCOUNT') {
        const pct = Number(rule.multiplier ?? 0);
        if (pct > 0 && subtotalNow > 0) {
          const amount = this.normalizeMoney((subtotalNow * pct) / 100);
          if (amount > 0) {
            discountTotal = this.normalizeMoney(discountTotal + amount);
            appliedRuleCodes.push(code || rule.id);
          }
        }
        continue;
      }

      if (rule.ruleType === 'MULTIPLIER') {
        const multiplier = Number(rule.multiplier ?? 0);
        if (multiplier <= 0 || subtotalNow <= 0) {
          continue;
        }

        const target = this.normalizeMoney(subtotalNow * multiplier);
        const delta = this.normalizeMoney(target - subtotalNow);
        if (!delta) {
          continue;
        }

        if (delta > 0) {
          pushItem(
            `${ruleName} (x${multiplier})`,
            delta,
            { source: 'QUOTE_GLOBAL_RULE', code, multiplier },
            rule.id,
          );
        } else {
          discountTotal = this.normalizeMoney(discountTotal + Math.abs(delta));
        }

        appliedRuleCodes.push(code || rule.id);
      }
    }

    const subtotal = this.normalizeMoney(
      items.reduce((sum, item) => sum + item.lineTotal, 0),
    );
    const normalizedDiscount = this.normalizeMoney(discountTotal);
    const normalizedDisplacement = this.normalizeMoney(displacementFee);
    const totalAmount = this.normalizeMoney(
      subtotal + normalizedDisplacement - normalizedDiscount,
    );

    return {
      items,
      subtotal,
      displacementFee: normalizedDisplacement,
      discountTotal: normalizedDiscount,
      totalAmount,
      appliedRuleCodes,
      optionAdjustments,
    };
  }

  private findMatchingOptionWithPriceDelta(
    options:
      | Array<{
          serviceVariantId?: string | null;
          value?: string | null;
          label?: string | null;
          priceDelta?: unknown;
          metadata?: Prisma.JsonValue | null;
        }>
      | null
      | undefined,
    answerValue: string,
  ) {
    if (!Array.isArray(options) || options.length === 0) {
      return null;
    }

    const normalizedAnswer = this.normalizeForComparison(answerValue);
    if (!normalizedAnswer) {
      return null;
    }

    const answerTokens = normalizedAnswer.split(' ').filter(Boolean);

    for (const option of options) {
      const value = this.normalizeForComparison(String(option?.value || ''));
      const label = this.normalizeForComparison(String(option?.label || ''));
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

  private shouldApplyGlobalRule(
    metadata: Prisma.JsonValue | null,
    collectedAnswers: Record<string, unknown>,
  ): boolean {
    const config = this.toPlainObject(metadata);
    const stepKey =
      typeof config.stepKey === 'string' ? config.stepKey.trim() : '';
    if (!stepKey) {
      return true;
    }

    const answerRaw = collectedAnswers[stepKey];
    if (answerRaw === null || answerRaw === undefined) {
      return false;
    }

    const expectedValue = config.expectedValue;
    if (expectedValue === null || expectedValue === undefined) {
      return true;
    }

    const normalizedAnswer = this.normalizeForComparison(String(answerRaw));
    if (!normalizedAnswer) {
      return false;
    }

    if (Array.isArray(expectedValue)) {
      return expectedValue.some((entry) => {
        const normalizedExpected = this.normalizeForComparison(String(entry));
        return normalizedExpected === normalizedAnswer;
      });
    }

    const normalizedExpected = this.normalizeForComparison(
      String(expectedValue),
    );
    return normalizedExpected === normalizedAnswer;
  }

  private countCollectedAnswers(
    collectedAnswers: Record<string, unknown>,
  ): number {
    return Object.values(collectedAnswers).filter((value) =>
      this.hasMeaningfulAnswer(value),
    ).length;
  }

  private hasMeaningfulAnswer(value: unknown): boolean {
    if (value === null || value === undefined) {
      return false;
    }

    const text = String(value).trim();
    return text.length > 0;
  }

  private normalizeCollectedAnswerForStep(
    step: any,
    answerValue: string,
  ): string {
    const normalizedInput = String(answerValue || '').trim();
    if (!normalizedInput) {
      return '';
    }

    const answerType = String(step?.answerType || '').toUpperCase();
    const normalizedForMatch = this.normalizeForComparison(normalizedInput);

    if (answerType === 'CHOICE' || answerType === 'MULTI_CHOICE') {
      const matchedOption = this.matchOptionByAnswer(step, normalizedForMatch);
      if (matchedOption) {
        const optionValue = String(
          matchedOption.value || matchedOption.label || '',
        ).trim();
        if (optionValue) {
          return optionValue;
        }
      }
    }

    if (answerType === 'BOOLEAN') {
      if (['sim', 's', 'yes', 'y', 'true', '1'].includes(normalizedForMatch)) {
        return 'sim';
      }

      if (['nao', 'n', 'no', 'false', '0'].includes(normalizedForMatch)) {
        return 'nao';
      }
    }

    return normalizedInput;
  }

  private applyImplicitAnswersFromInitialMessage(
    steps: Array<any>,
    inboundMessage: string,
    collectedAnswers: Record<string, unknown>,
    currentStepKey?: string | null,
  ): void {
    const message = String(inboundMessage || '').trim();
    if (!message) {
      return;
    }

    const normalizedMessage = this.normalizeForComparison(message);
    const locationSnippet = this.extractLocationSnippet(message);

    for (const step of steps || []) {
      const stepKey = String(step?.key || '').trim();
      if (!stepKey || stepKey === currentStepKey) {
        continue;
      }

      if (this.hasMeaningfulAnswer(collectedAnswers[stepKey])) {
        continue;
      }

      const answerType = String(step?.answerType || '').toUpperCase();

      if (answerType === 'CHOICE' || answerType === 'MULTI_CHOICE') {
        const matchedOption = this.matchOptionByAnswer(step, normalizedMessage);
        if (matchedOption) {
          const optionValue = String(
            matchedOption.value || matchedOption.label || '',
          ).trim();
          if (optionValue) {
            collectedAnswers[stepKey] = optionValue;
            continue;
          }
        }
      }

      if (
        locationSnippet &&
        (answerType === 'LOCATION' || this.isLocationStep(step))
      ) {
        collectedAnswers[stepKey] = locationSnippet;
      }
    }
  }

  private isLocationStep(step: any): boolean {
    const mergedText = [step?.key, step?.title, step?.question]
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .join(' ');

    const normalized = this.normalizeForComparison(mergedText);
    if (!normalized) {
      return false;
    }

    return /(enderec|local|bairro|cidade|rua|avenida|condominio|apartamento|apto|casa|sobrado|sala|pavilhao|cep|zona|centro)/.test(
      normalized,
    );
  }

  private extractLocationSnippet(message: string): string | null {
    const text = String(message || '').trim();
    if (!text) {
      return null;
    }

    const hasLocationSignal =
      /(rua|r\.|avenida|av\.|travessa|alameda|rodovia|estrada|bairro|cidade|cep|apartamento|apto|casa|sobrado|sala|pavilhao|condominio|quadra|lote|centro|zona|local|endereco|numero|num\b)/i.test(
        text,
      );
    if (!hasLocationSignal) {
      return null;
    }

    const prepositionMatch = text.match(
      /\b(?:em|no|na|nos|nas)\s+([^.!?]{3,120})/i,
    );
    if (prepositionMatch?.[1]) {
      return prepositionMatch[1].trim();
    }

    return text.length > 180 ? `${text.slice(0, 177).trim()}...` : text;
  }

  private resolveNextUnansweredStep(
    orderedSteps: Array<any>,
    startStepKey: string | null,
    collectedAnswers: Record<string, unknown>,
  ): { key: string; order: number } | null {
    if (!startStepKey) {
      return null;
    }

    const stepByKey = new Map(
      (orderedSteps || []).map((step) => [String(step.key), step]),
    );
    const visited = new Set<string>();
    let currentKey: string | null = startStepKey;

    while (currentKey) {
      const currentStep = stepByKey.get(currentKey);
      if (!currentStep) {
        return null;
      }

      const isRequired = currentStep?.isRequired !== false;
      const hasAnswer = this.hasMeaningfulAnswer(
        collectedAnswers[currentStep.key],
      );

      if (isRequired && !hasAnswer) {
        return {
          key: currentStep.key,
          order: Number(currentStep.order || 0),
        };
      }

      if (visited.has(currentStep.key)) {
        return null;
      }
      visited.add(currentStep.key);

      const answeredValue = hasAnswer
        ? String(collectedAnswers[currentStep.key] || '').trim()
        : '';
      const branchNextStepKey = answeredValue
        ? this.resolveGraphTransition(currentStep, answeredValue, orderedSteps)
        : null;

      if (
        branchNextStepKey &&
        stepByKey.has(branchNextStepKey) &&
        !visited.has(branchNextStepKey)
      ) {
        currentKey = branchNextStepKey;
        continue;
      }

      const currentIndex = orderedSteps.findIndex(
        (step) => step.key === currentStep.key,
      );
      const sequentialNextStep =
        currentIndex >= 0 ? orderedSteps[currentIndex + 1] : null;

      currentKey = sequentialNextStep?.key || null;
    }

    return null;
  }

  private buildNoDraftFallbackMessage(): string {
    return NO_DRAFT_FALLBACK_MESSAGE;
  }

  private isApprovalGateStatus(status: string | null | undefined): boolean {
    return status === 'WAITING_HUMAN' || status === 'WAITING_CUSTOMER';
  }

  private buildApprovalGateMessage(status: string | null | undefined): string {
    if (status === 'WAITING_CUSTOMER') {
      return 'Seu orcamento foi enviado para validacao e estamos aguardando sua aprovacao no WhatsApp. Assim que voce aprovar, seguimos para endereco e forma de pagamento.';
    }

    return 'Recebi sua resposta. Neste momento o orcamento esta em revisao da equipe. Assim que a aprovacao interna for concluida, seguimos para endereco e forma de pagamento.';
  }

  private isSensitiveQuoteStep(step: any): boolean {
    if (!step) {
      return false;
    }

    const config = this.toPlainObject(step?.config);
    const collectAfterStatus = String(
      config.collectAfterQuoteStatus || config.requiresQuoteStatus || '',
    )
      .trim()
      .toUpperCase();

    if (collectAfterStatus === 'APPROVED') {
      return true;
    }

    if (config.isSensitive === true || config.requiresApproval === true) {
      return true;
    }

    const text = [step?.key, step?.title, step?.question]
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .join(' ');
    const normalized = this.normalizeForComparison(text);

    if (!normalized) {
      return false;
    }

    const addressSignal =
      /(enderec|logradouro|rua|bairro|cidade|cep|numero|complemento|local instal|instalacao local)/.test(
        normalized,
      );
    const paymentSignal =
      /(pagament|forma pagamento|pix|cartao|credito|debito|dinheiro)/.test(
        normalized,
      );

    return addressSignal || paymentSignal;
  }

  private async resolveSensitiveStepGateStatusForSnapshot(
    tenantId: string,
    state: {
      quoteDraftId: string | null;
    },
    currentStep: any,
  ): Promise<'WAITING_HUMAN' | 'WAITING_CUSTOMER' | null> {
    if (!this.isSensitiveQuoteStep(currentStep)) {
      return null;
    }

    if (!state.quoteDraftId) {
      return 'WAITING_HUMAN';
    }

    const quoteStatus = await this.getQuoteDraftStatus(
      tenantId,
      state.quoteDraftId,
    );
    if (quoteStatus === 'APPROVED') {
      return null;
    }

    if (quoteStatus === 'SENT') {
      return 'WAITING_CUSTOMER';
    }

    return 'WAITING_HUMAN';
  }

  private async resolveSensitiveStepGate(
    tenantId: string,
    template: {
      id: string;
      name: string;
      steps?: Array<{
        key: string;
        title?: string | null;
        question?: string | null;
        options?: Array<{
          serviceVariantId?: string | null;
          value?: string | null;
          label?: string | null;
          priceDelta?: unknown;
          metadata?: Prisma.JsonValue | null;
        }>;
      }>;
    },
    state: {
      id: string;
      status: string;
      clientId: string;
      conversationId: string;
      quoteDraftId: string | null;
      collectedAnswers: Prisma.JsonValue;
    },
    nextStep: any,
    collectedAnswers: Record<string, unknown>,
  ): Promise<{
    blocked: boolean;
    conversationStatus: 'WAITING_HUMAN' | 'WAITING_CUSTOMER';
    quoteDraftId: string | null;
  }> {
    if (!this.isSensitiveQuoteStep(nextStep)) {
      return {
        blocked: false,
        conversationStatus: 'WAITING_CUSTOMER',
        quoteDraftId: state.quoteDraftId,
      };
    }

    const quoteDraftId =
      state.quoteDraftId ||
      (await this.ensureQuoteDraftForApprovalGate(
        tenantId,
        template,
        state,
        collectedAnswers,
      ));

    const quoteStatus = quoteDraftId
      ? await this.getQuoteDraftStatus(tenantId, quoteDraftId)
      : null;

    if (quoteStatus === 'APPROVED') {
      return {
        blocked: false,
        conversationStatus: 'WAITING_CUSTOMER',
        quoteDraftId,
      };
    }

    return {
      blocked: true,
      conversationStatus:
        quoteStatus === 'SENT' ? 'WAITING_CUSTOMER' : 'WAITING_HUMAN',
      quoteDraftId,
    };
  }

  private async ensureQuoteDraftForApprovalGate(
    tenantId: string,
    template: {
      id: string;
      name: string;
      steps?: Array<{
        key: string;
        title?: string | null;
        question?: string | null;
        options?: Array<{
          serviceVariantId?: string | null;
          value?: string | null;
          label?: string | null;
          priceDelta?: unknown;
          metadata?: Prisma.JsonValue | null;
        }>;
      }>;
    },
    state: {
      id: string;
      status: string;
      clientId: string;
      conversationId: string;
      quoteDraftId: string | null;
      collectedAnswers: Prisma.JsonValue;
    },
    collectedAnswers: Record<string, unknown>,
  ): Promise<string | null> {
    return this.ensureQuoteDraftForCompletedState(tenantId, template, {
      ...state,
      status: 'COMPLETED',
      collectedAnswers: this.toInputJson(
        collectedAnswers,
      ) as unknown as Prisma.JsonValue,
    });
  }

  private async getQuoteDraftStatus(
    tenantId: string,
    quoteDraftId: string,
  ): Promise<string | null> {
    const draft = await this.prisma.quoteDraft.findFirst({
      where: {
        id: quoteDraftId,
        tenantId,
      },
      select: {
        status: true,
      },
    });

    return draft?.status || null;
  }

  private async syncClientPersonalDataFromStep(
    tenantId: string,
    clientId: string,
    step: any,
    answerValue: string,
  ): Promise<void> {
    const normalizedAnswer = String(answerValue || '').trim();
    if (!normalizedAnswer) {
      return;
    }

    const personalFieldKind = this.resolvePersonalFieldKind(step);
    if (!personalFieldKind) {
      return;
    }

    if (personalFieldKind === 'cpf') {
      const normalizedCpf = normalizedAnswer.replace(/\D/g, '');
      if (normalizedCpf.length !== 11 && normalizedCpf.length !== 14) {
        return;
      }

      await this.prisma.client.updateMany({
        where: {
          id: clientId,
          tenantId,
        },
        data: {
          cpfCnpj: normalizedCpf,
        },
      });
      return;
    }

    if (normalizedAnswer.length < 2) {
      return;
    }

    await this.prisma.client.updateMany({
      where: {
        id: clientId,
        tenantId,
      },
      data: {
        name: normalizedAnswer,
      },
    });
  }

  private resolvePersonalFieldKind(step: any): 'name' | 'cpf' | null {
    const text = [step?.key, step?.title, step?.question]
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .join(' ');
    const normalized = this.normalizeForComparison(text);

    if (!normalized) {
      return null;
    }

    if (/(cpf|cnpj)/.test(normalized)) {
      return 'cpf';
    }

    if (/(nome|contato|cliente)/.test(normalized)) {
      return 'name';
    }

    return null;
  }

  private normalizeMoney(value?: number | null): number {
    const parsed = Number(value ?? 0);
    if (!Number.isFinite(parsed)) {
      return 0;
    }

    return Number(parsed.toFixed(2));
  }

  private resolveGraphTransition(
    step: any,
    answerValue: string,
    orderedSteps: Array<{ key: string }>,
  ): string | null {
    const transitions = this.resolveStepTransitions(step);
    const validKeys = new Set((orderedSteps || []).map((entry) => entry.key));

    for (const transition of transitions) {
      if (!validKeys.has(transition.targetStepKey)) {
        continue;
      }

      if (this.matchesTransitionCondition(step, transition, answerValue)) {
        return transition.targetStepKey;
      }
    }

    return null;
  }

  private resolveStepTransitions(step: any): Array<{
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

    const config = this.toPlainObject(step?.config);
    const graph = this.toPlainObject(config.graph);
    const rawTransitions = Array.isArray(graph.transitions)
      ? graph.transitions
      : Array.isArray(config.transitions)
        ? config.transitions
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

    const legacyNextStepKey = this.extractNextStepKey(step?.config);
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

    if (Array.isArray(step?.options)) {
      step.options.forEach((option: any, index: number) => {
        const optionNextStepKey = this.extractNextStepKey(option?.metadata);
        if (!optionNextStepKey) {
          return;
        }

        pushTransition(
          {
            targetStepKey: optionNextStepKey,
            conditionType: 'OPTION_VALUE',
            expectedValue: String(option?.value || ''),
            priority:
              typeof option?.order === 'number' ? option.order : undefined,
          },
          typeof option?.order === 'number' ? option.order : 2000 + index,
        );
      });
    }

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

  private matchesTransitionCondition(
    step: any,
    transition: {
      conditionType: string;
      expectedValue?: string;
    },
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
      const matchedOption = this.matchOptionByAnswer(step, normalizedAnswer);
      if (!matchedOption) {
        return expected ? normalizedAnswer === expected : false;
      }

      if (!expected) {
        return true;
      }

      return (
        this.normalizeForComparison(String(matchedOption.value || '')) ===
        expected
      );
    }

    return false;
  }

  private matchOptionByAnswer(step: any, normalizedAnswer: string): any | null {
    if (!Array.isArray(step?.options) || !normalizedAnswer) {
      return null;
    }

    const answerTokens = normalizedAnswer.split(' ').filter(Boolean);
    for (const option of step.options) {
      const value = this.normalizeForComparison(String(option?.value || ''));
      const label = this.normalizeForComparison(String(option?.label || ''));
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

  private normalizeForComparison(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private async resolveQuoteActor(tenantId: string, clientPhone: string) {
    const client = await this.prisma.client.upsert({
      where: {
        tenantId_phone: {
          tenantId,
          phone: clientPhone,
        },
      },
      create: {
        tenantId,
        phone: clientPhone,
        name: clientPhone,
        source: 'whatsapp',
      },
      update: {},
      select: { id: true, name: true },
    });

    const conversation = await this.prisma.conversation.upsert({
      where: {
        tenantId_clientPhone: {
          tenantId,
          clientPhone,
        },
      },
      create: {
        tenantId,
        clientPhone,
        clientName: client.name || clientPhone,
        status: 'BOT',
        pipelineState: 'GATHERING',
        lastMessageAt: new Date(),
      },
      update: {
        lastMessageAt: new Date(),
      },
      select: { id: true },
    });

    return {
      clientId: client.id,
      conversationId: conversation.id,
    };
  }

  private toPlainObject(value: any): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {};
    }
    return value as Record<string, unknown>;
  }

  private toInputJson(value: Record<string, unknown>): Prisma.InputJsonValue {
    return value as Prisma.InputJsonObject;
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

    const globalOpenHours = await this.prisma.businessHour.findMany({
      where: { tenantId, professionalId: null, isOpen: true },
      select: { id: true },
      take: 1,
    });
    const hasGlobalOpen = globalOpenHours.length > 0;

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

    return professionals
      .filter((p) => {
        const specific = p.businessHours || [];
        return specific.length > 0
          ? specific.some((bh) => bh.isOpen)
          : hasGlobalOpen;
      })
      .map((p) => ({
        id: p.id,
        name: p.name,
        sex: p.sex,
        description: p.description,
      }));
  }
}
