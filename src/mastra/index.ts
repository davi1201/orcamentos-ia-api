import { google } from '@ai-sdk/google';
import { Agent } from '@mastra/core/agent';
import { Mastra } from '@mastra/core/mastra';
import { InMemoryStore } from '@mastra/core/storage';
import { createTool } from '@mastra/core/tools';
import { createStep, createWorkflow } from '@mastra/core/workflows';
import { MastraEditor } from '@mastra/editor';
import { Memory } from '@mastra/memory';
import { z } from 'zod';

const modelId = process.env.MASTRA_LOCAL_MODEL || 'gemini-2.5-flash';

const quoteInputSchema = z.object({
  serviceName: z.string().min(2).describe('Nome do servico desejado.'),
  complexity: z.enum(['baixa', 'media', 'alta']).default('media'),
  durationMinutes: z
    .number()
    .int()
    .min(15)
    .max(600)
    .default(60)
    .describe('Duracao esperada em minutos.'),
});

const quoteOutputSchema = z.object({
  estimatedPrice: z.number().nonnegative(),
  estimatedDurationMinutes: z.number().int().positive(),
  summary: z.string(),
});

type QuoteInput = z.input<typeof quoteInputSchema>;
type QuoteOutput = z.infer<typeof quoteOutputSchema>;

function buildQuotePreview(input: QuoteInput): QuoteOutput {
  const complexity = input.complexity ?? 'media';
  const durationMinutes = input.durationMinutes ?? 60;

  const multiplierByComplexity: Record<'baixa' | 'media' | 'alta', number> = {
    baixa: 1,
    media: 1.35,
    alta: 1.8,
  };

  const hourlyBaseRate = 120;
  const estimatedPrice = Number(
    (
      (durationMinutes / 60) *
      hourlyBaseRate *
      multiplierByComplexity[complexity]
    ).toFixed(2),
  );

  return {
    estimatedPrice,
    estimatedDurationMinutes: durationMinutes,
    summary: `Previa para ${input.serviceName}: R$ ${estimatedPrice.toFixed(2)} para ${durationMinutes} minutos.`,
  };
}

export const healthCheckTool = createTool({
  id: 'health_check',
  description:
    'Retorna status do runtime local para validar se o Mastra Studio esta operacional.',
  inputSchema: z.object({}),
  outputSchema: z.object({
    status: z.literal('ok'),
    model: z.string(),
    timestamp: z.string(),
  }),
  execute: async () => ({
    status: 'ok' as const,
    model: modelId,
    timestamp: new Date().toISOString(),
  }),
});

export const estimateQuoteTool = createTool({
  id: 'estimate_quote',
  description:
    'Gera uma previa de orcamento local com base no servico, complexidade e duracao.',
  inputSchema: quoteInputSchema,
  outputSchema: quoteOutputSchema,
  execute: async (input) => buildQuotePreview(input),
});

const quotePreviewStep = createStep({
  id: 'quote-preview-step',
  description: 'Consolida dados de entrada e retorna uma previa de orcamento.',
  inputSchema: quoteInputSchema,
  outputSchema: quoteOutputSchema,
  execute: async ({ inputData }) => buildQuotePreview(inputData),
});

export const quotePreviewWorkflow = createWorkflow({
  id: 'quote-preview-workflow',
  description: 'Workflow de demonstracao para gerar previa de orcamento.',
  inputSchema: quoteInputSchema,
  outputSchema: quoteOutputSchema,
})
  .then(quotePreviewStep)
  .commit();

const defaultMemory = new Memory({
  options: {
    lastMessages: 20,
    semanticRecall: false,
    workingMemory: {
      enabled: true,
      scope: 'thread',
      template:
        '# Contexto\n- Nome do cliente:\n- Servico de interesse:\n- Orcamento esperado:\n- Proximo passo:',
    },
  },
});

export const orcamentoTestAgent = new Agent({
  id: 'orcamento-test-agent',
  name: 'Orcamento Test Agent',
  instructions:
    'Voce e um assistente de testes do projeto Orcamento IA. Responda em portugues do Brasil de forma curta e objetiva.',
  model: google(modelId),
  tools: {
    health_check: healthCheckTool,
  },
  memory: defaultMemory,
});

export const orcamentoAssistant = new Agent({
  id: 'orcamento-assistant',
  name: 'Orcamento Assistant',
  instructions:
    'Voce e o assistente principal de orcamentos. Seja objetivo e use as ferramentas quando apropriado.',
  model: google(modelId),
  tools: {
    health_check: healthCheckTool,
    estimate_quote: estimateQuoteTool,
  },
  workflows: {
    quote_preview_workflow: quotePreviewWorkflow,
  },
  memory: defaultMemory,
});

export const mastra = new Mastra({
  storage: new InMemoryStore({ id: 'mastra-local-store' }),
  editor: new MastraEditor(),
  agents: {
    orcamentoAssistant,
    orcamentoTestAgent,
  },
  tools: {
    health_check: healthCheckTool,
    estimate_quote: estimateQuoteTool,
  },
  workflows: {
    quote_preview_workflow: quotePreviewWorkflow,
  },
  memory: {
    default: defaultMemory,
  },
});

export default mastra;
