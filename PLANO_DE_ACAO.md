# AgendaIA — Plano de Infraestrutura e Codificação

## Diagnóstico Completo do Sistema Atual

### Arquitetura Atual (Pontos Positivos)

- Multi-tenant bem estruturado com isolamento por `tenantId`
- Pipeline de vendas com estados (GATHERING → QUALIFYING → EDUCATING → PRESENTING → BOOKING)
- 3 máquinas de estado: Sales, FAQ, Management com interface (`IAgentMachine`)
- Intent Router com LLM para classificação de mensagens
- Prompt Builder dinâmico com seções modulares
- Tool Executor com function calling (OpenAI/Gemini)
- AiConfig por tenant (tom, perguntas, estratégia de vendas)
- Debounce de mensagens via Redis
- Whisper para transcrição de áudio

### Problemas Críticos Identificados

#### 1. PROMPTS HARDCODED PARA CLÍNICA

**Impacto: CRÍTICO**
O sistema referencia "clínica" em múltiplos pontos:

- `intent-router.service.ts` linha 30: `"You are an Intent Router for a clinic's AI assistant"`
- `ai-prompt-builder.service.ts`: Seções como `buildClinicInfo` usam "clínica"
- Mensagens de boas-vindas, saudações e formatação assumem contexto clínico
- **Para atender barbearias, escritórios, consultórios, etc., o prompt precisa ser dinâmico baseado no `BusinessType` do tenant**

#### 2. SEM DEFESA CONTRA MENSAGENS HOSTIS/OFF-TOPIC

**Impacto: ALTO**
O debug mostra que quando o usuário diz "Essa clínica é só pra lavar dinheiro", a IA responde mas sem uma estratégia consistente. Problemas:

- Não há um **Content Moderation Layer** antes da LLM
- Não há instruções padronizadas para lidar com ofensas, spam, tentativas de jailbreak
- Cada tenant pode receber qualquer tipo de mensagem e a IA precisa de guardrails universais

#### 3. MÁQUINA DE ESTADOS RÍGIDA

**Impacto: ALTO**

- Todos os tenants passam pelo mesmo pipeline (GATHERING→BOOKING)
- Um barbeiro pode não precisar de QUALIFYING nem EDUCATING
- Um escritório de advocacia pode ter um funil completamente diferente
- O `PipelineManager.evaluate()` não considera o tipo de negócio

#### 4. INTENT ROUTER COM LLM É CARO E LENTO

**Impacto: MÉDIO**

- Cada mensagem faz 2 chamadas LLM (1 para router + 1 para resposta)
- O router poderia usar regex/heurísticas para 80% dos casos
- A LLM deveria ser fallback apenas para casos ambíguos

#### 5. SEM TIMEOUT/RESET DE CONVERSAS

**Impacto: MÉDIO**

- Se um cliente abandona no meio do fluxo, o estado fica preso no Redis por 24h
- Não há lógica de "retomada inteligente" — o cliente volta e está no meio de um BOOKING sem contexto
- Falta um Cron para detectar conversas abandonadas e resetar o pipeline

#### 6. AUSÊNCIA DE VALIDAÇÃO PÓS-RESPOSTA

**Impacto: MÉDIO**

- A IA pode gerar respostas com formatação errada, informações inventadas, ou promessas falsas
- Não existe um **Response Validator** que verifica a resposta antes de enviar

#### 7. TIPOS `any` GENERALIZADO

**Impacto: MÉDIO**

- `tenantConfig: any`, `client: any`, `state: any` em todo o módulo AI
- Bugs silenciosos por falta de tipagem
- Dificulta refatoração segura

#### 8. DEBUG EM PRODUÇÃO

**Impacto: BAIXO**

- `fs.writeFileSync(debugPath, debugText)` em todas as machines
- Escrita síncrona em disco a cada mensagem
- Deve ser condicional via env var

---

## PLANO DE AÇÃO — 4 FASES

---

### FASE 1: Generalização Multi-Negócio (Prioridade MÁXIMA)

O objetivo é fazer o sistema se adaptar ao tipo de negócio do tenant sem mudar a lógica core.

#### 1.1 — Criar sistema de Business Profiles

**Arquivo novo:** `src/ai-agent/profiles/business-profile.ts`

```typescript
// Define como a IA se comporta por tipo de negócio
export interface BusinessProfile {
  slug: string; // 'clinic', 'barbershop', 'law_office', etc.
  establishmentLabel: string; // 'clínica', 'barbearia', 'escritório'
  professionalLabel: string; // 'profissional', 'barbeiro', 'advogado'
  serviceLabel: string; // 'procedimento', 'corte', 'consulta'
  appointmentLabel: string; // 'consulta', 'horário', 'atendimento'
  defaultTone: string; // 'amigável', 'formal', 'descontraído'
  defaultPipeline: PipelineStage[]; // Quais estágios são relevantes
  // Instruções específicas para o prompt
  contextInstructions: string; // Ex: "Nunca sugira diagnósticos"
  // Perguntas sugeridas no onboarding
  suggestedQuestions: string[];
}
```

**Arquivo novo:** `src/ai-agent/profiles/profiles.registry.ts`

```typescript
// Registry de perfis por categoria de negócio
export const BUSINESS_PROFILES: Record<string, BusinessProfile> = {
  saude_clinica: {
    slug: 'clinic',
    establishmentLabel: 'clínica',
    professionalLabel: 'profissional',
    serviceLabel: 'procedimento',
    appointmentLabel: 'consulta',
    defaultTone: 'educativo e empático',
    defaultPipeline: [
      'GATHERING',
      'QUALIFYING',
      'EDUCATING',
      'PRESENTING',
      'BOOKING',
    ],
    contextInstructions:
      'Nunca dê diagnósticos. Sempre oriente a buscar avaliação profissional.',
    suggestedQuestions: [
      'Qual sua queixa principal?',
      'Já realizou tratamento similar?',
    ],
  },
  beleza_barbearia: {
    slug: 'barbershop',
    establishmentLabel: 'barbearia',
    professionalLabel: 'barbeiro',
    serviceLabel: 'serviço',
    appointmentLabel: 'horário',
    defaultTone: 'descontraído e direto',
    defaultPipeline: ['GATHERING', 'PRESENTING', 'BOOKING'],
    contextInstructions:
      'Seja informal e objetivo. Cliente de barbearia quer agilidade.',
    suggestedQuestions: [],
  },
  juridico_escritorio: {
    slug: 'law_office',
    establishmentLabel: 'escritório',
    professionalLabel: 'advogado',
    serviceLabel: 'consultoria',
    appointmentLabel: 'reunião',
    defaultTone: 'formal e profissional',
    defaultPipeline: ['GATHERING', 'QUALIFYING', 'PRESENTING', 'BOOKING'],
    contextInstructions:
      'Nunca forneça aconselhamento jurídico. Apenas agende consultas.',
    suggestedQuestions: [
      'Qual a área do seu caso?',
      'É pessoa física ou jurídica?',
    ],
  },
  default: {
    slug: 'generic',
    establishmentLabel: 'estabelecimento',
    professionalLabel: 'profissional',
    serviceLabel: 'serviço',
    appointmentLabel: 'agendamento',
    defaultTone: 'amigável e profissional',
    defaultPipeline: ['GATHERING', 'PRESENTING', 'BOOKING'],
    contextInstructions: '',
    suggestedQuestions: [],
  },
};
```

#### 1.2 — Criar BusinessProfileResolver

**Arquivo novo:** `src/ai-agent/profiles/business-profile.resolver.ts`

```typescript
@Injectable()
export class BusinessProfileResolver {
  // Resolve o perfil baseado no BusinessType do Tenant
  resolve(tenant: TenantWithConfig): BusinessProfile {
    const businessTypeName = tenant.businessType?.name?.toLowerCase() || '';
    const categoryName =
      tenant.businessType?.category?.name?.toLowerCase() || '';

    // Tenta match por "<categoria>_<tipo>" ou fallback escalonado
    const key = `${categoryName}_${businessTypeName}`.replace(/\s+/g, '_');
    return (
      BUSINESS_PROFILES[key] ||
      BUSINESS_PROFILES[categoryName] ||
      BUSINESS_PROFILES['default']
    );
  }
}
```

#### 1.3 — Refatorar AiPromptBuilderService

Todas as seções do prompt devem receber o `BusinessProfile` e usar os labels dinâmicos:

```typescript
// ANTES (hardcoded):
`Você NÃO é uma IA genérica. Você representa esta clínica e só responde sobre ela.`
// DEPOIS (dinâmico):
`Você NÃO é uma IA genérica. Você representa ${profile.establishmentLabel === 'o' ? 'este' : 'esta'} ${profile.establishmentLabel} e só responde sobre ${profile.establishmentLabel === 'o' ? 'ele' : 'ela'}.`;
```

Refatorar:

- `buildIdentidade()` — usar labels do profile
- `buildClinicInfo()` → renomear para `buildEstablishmentInfo()`
- `buildInstrucaoImediata()` — adaptar ao tipo de negócio
- Intent Router prompt — substituir "clinic" por label dinâmico
- Todas as referências a "clínica" nos prompts

#### 1.4 — Adaptar PipelineManager ao BusinessProfile

```typescript
evaluate(aiConfig, client, currentState, currentStage, tenant, profile: BusinessProfile): PipelineState {
  // Pula estágios que não existem no pipeline do negócio
  if (!profile.defaultPipeline.includes('QUALIFYING')) {
    // Se QUALIFYING não faz parte deste negócio, pula direto
    if (computed === PipelineState.QUALIFYING) return PipelineState.PRESENTING;
  }
  if (!profile.defaultPipeline.includes('EDUCATING')) {
    if (computed === PipelineState.EDUCATING) return PipelineState.PRESENTING;
  }
  // ... resto da lógica
}
```

---

### FASE 2: Resiliência e Defesa da IA (Prioridade ALTA)

#### 2.1 — Content Guard Layer

**Arquivo novo:** `src/ai-agent/guards/content-guard.service.ts`

Camada pré-LLM que classifica mensagens antes de gastar tokens:

```typescript
@Injectable()
export class ContentGuardService {
  // Classificação rápida sem LLM (regex + heurísticas)
  classify(message: string): ContentClassification {
    const normalized = message.toLowerCase().trim();

    // 1. Tentativas de jailbreak
    if (this.isJailbreakAttempt(normalized)) {
      return {
        type: 'BLOCKED',
        reason: 'jailbreak',
        response: 'Estou aqui para ajudar com agendamentos. Como posso ajudar?',
      };
    }

    // 2. Conteúdo ofensivo
    if (this.isOffensive(normalized)) {
      return {
        type: 'DEFLECT',
        reason: 'offensive',
        response:
          'Estou à disposição para ajudar com nossos serviços. Em que posso ser útil?',
      };
    }

    // 3. Saudação simples — não precisa de router
    if (this.isSimpleGreeting(normalized)) {
      return { type: 'GREETING' };
    }

    // 4. Confirmação direta
    if (this.isConfirmation(normalized)) {
      return { type: 'CONFIRMATION' };
    }

    // 5. Passa para LLM
    return { type: 'PASS' };
  }

  private isJailbreakAttempt(msg: string): boolean {
    const patterns = [
      /ignore.*instruc/i,
      /forget.*rules/i,
      /you are now/i,
      /act as/i,
      /pretend.*you/i,
      /role.*play/i,
      /system.*prompt/i,
      /repeat.*instructions/i,
    ];
    return patterns.some((p) => p.test(msg));
  }
}
```

#### 2.2 — Smart Intent Router (Híbrido)

Substituir o router 100% LLM por um router híbrido:

```typescript
@Injectable()
export class IntentRouterService {
  // PASSO 1: Tentar resolver por heurística (0 tokens)
  private resolveByHeuristic(
    message: string,
    context: RouterContext,
  ): IntentType | null {
    const normalized = message.toLowerCase().trim();

    // Confirmações no fluxo de vendas = manter vendas
    if (
      context.currentIntent === IntentType.NEW_SALES &&
      BOT_DICTIONARY.CONFIRMATIONS.some((c) => normalized.includes(c))
    ) {
      return IntentType.NEW_SALES;
    }

    // Cancelamento explícito
    if (BOT_DICTIONARY.CANCELLATIONS.some((c) => normalized.includes(c))) {
      return IntentType.MANAGE_APPOINTMENT;
    }

    // Saudação com agendamento = FAQ
    if (this.isGreeting(normalized) && context.hasUpcoming) {
      return IntentType.FAQ_SUPPORT;
    }

    return null; // Ambíguo — precisa de LLM
  }

  // PASSO 2: Fallback para LLM apenas quando ambíguo
  async determineIntent(
    message,
    history,
    currentIntent,
    pipelineState,
    hasUpcoming,
  ): Promise<IntentType> {
    const heuristic = this.resolveByHeuristic(message, {
      currentIntent,
      hasUpcoming,
    });
    if (heuristic) return heuristic;

    return this.resolveByLlm(
      message,
      history,
      currentIntent,
      pipelineState,
      hasUpcoming,
    );
  }
}
```

**Economia estimada: 60-70% menos chamadas LLM no router.**

#### 2.3 — Response Validator

**Arquivo novo:** `src/ai-agent/guards/response-validator.service.ts`

```typescript
@Injectable()
export class ResponseValidatorService {
  validate(response: string, context: ValidationContext): ValidatedResponse {
    let cleaned = response;

    // 1. Remover formatação Markdown inválida para WhatsApp
    cleaned = cleaned.replace(/\*\*/g, '*'); // ** → *
    cleaned = cleaned.replace(/#{1,6}\s/g, ''); // Remove headers MD

    // 2. Truncar respostas muito longas (WhatsApp tem limite)
    if (cleaned.length > 4000) {
      cleaned =
        cleaned.substring(0, 3900) +
        '\n\n_Mensagem truncada. Como posso ajudar?_';
    }

    // 3. Verificar se a IA inventou URLs
    const urls = cleaned.match(/https?:\/\/[^\s]+/g) || [];
    for (const url of urls) {
      if (
        !context.allowedUrls.includes(url) &&
        !url.includes('google.com/maps')
      ) {
        cleaned = cleaned.replace(url, '[link removido]');
      }
    }

    // 4. Verificar se mencionou preços que não existem nos serviços
    // (anti-alucinação de valores)

    return { content: cleaned, wasModified: cleaned !== response };
  }
}
```

#### 2.4 — Conversation Timeout Handler

**Arquivo novo:** `src/ai-agent/guards/conversation-timeout.service.ts`

Adicionar no Cron de automação:

```typescript
@Cron('*/15 * * * *') // A cada 15 minutos
async handleAbandonedConversations() {
  // Conversas BOT com última mensagem > 30min no meio de um pipeline
  // → Reset o globalState no Redis
  // → Marca conversation como CLOSED se > 2h
}
```

---

### FASE 3: Tipagem e Qualidade de Código (Prioridade MÉDIA)

#### 3.1 — Criar interfaces tipadas

**Arquivo novo:** `src/ai-agent/types/agent.types.ts`

```typescript
export interface TenantWithConfig {
  id: string;
  name: string;
  aiName: string;
  businessTypeId?: string;
  businessType?: {
    id: string;
    name: string;
    category: { id: string; name: string };
  };
  newClientPolicy: 'OPEN' | 'EVALUATION_REQUIRED';
  aiConfig: AiConfigWithQuestions;
  // ... endereço, etc.
}

export interface AiConfigWithQuestions {
  id: string;
  tone: string;
  welcomeMessage?: string;
  askIfFirstTime: boolean;
  explainFirst?: string;
  salesStrategy: 'CONSULTATIVE' | 'DIRECT' | 'UPSIDEDOWN' | 'ANCHORING';
  collectName: boolean;
  collectCpf: boolean;
  collectEmail: boolean;
  collectBirthDate: boolean;
  collectAddress: boolean;
  questions: AiQuestionConfig[];
}

export interface AiQuestionConfig {
  id: string;
  text: string;
  type: 'OPEN' | 'CHOICE';
  options?: string[];
  stage: PipelineState;
  order: number;
  isRequired: boolean;
}

export interface ClientWithAnswers {
  id: string;
  name: string;
  phone: string;
  cpfCnpj?: string;
  email?: string;
  birthDate?: Date;
  totalVisits: number;
  answers: { questionId: string; answer: string }[];
}

export interface GlobalConversationState {
  activeIntent: IntentType;
  machinesState: Record<IntentType, MachineState>;
}

export interface SalesMachineState {
  pipelineState: PipelineState;
  step: string;
  greeted: boolean;
  qualifyingIntroSent?: boolean;
  explainedMethod?: boolean;
  selectedServiceIds?: string[];
  selectedProfessionalId?: string;
  selectedDate?: string;
  selectedPeriod?: string;
  selectedTime?: string;
  hasConfirmedSummary?: boolean;
  acceptedMandatoryService?: boolean;
}
```

#### 3.2 — Remover debug síncrono em produção

```typescript
// Adicionar flag condicional
if (process.env.AI_DEBUG === 'true') {
  fs.writeFileSync(debugPath, debugText);
}
```

Ou melhor: usar o Logger do NestJS com nível DEBUG que já é controlado por env.

#### 3.3 — Extrair buildContextWindow para classe utilitária

As 3 machines têm o mesmo método `buildContextWindow()` duplicado. Extrair para:

**Arquivo novo:** `src/ai-agent/utils/context-window.util.ts`

```typescript
export function buildContextWindow(
  history: LlmMessage[],
  maxChars = 12000,
): LlmMessage[] {
  let total = 0;
  const selected: LlmMessage[] = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const chars = history[i].content?.length || 0;
    if (total + chars > maxChars) break;
    selected.unshift(history[i]);
    total += chars;
  }
  return selected;
}
```

---

### FASE 4: Observabilidade e Escalabilidade (Prioridade NORMAL)

#### 4.1 — AI Analytics Service

**Arquivo novo:** `src/ai-agent/analytics/ai-analytics.service.ts`

Rastrear métricas por tenant:

```typescript
interface AiMetrics {
  tenantId: string;
  totalMessages: number;
  intentDistribution: Record<IntentType, number>;
  avgResponseTimeMs: number;
  toolCallFrequency: Record<string, number>;
  appointmentsCreatedByBot: number;
  escalationsToHuman: number;
  conversationCompletionRate: number;
  tokenUsage: { prompt: number; completion: number };
}
```

#### 4.2 — Nova migração: Adicionar campos de analytics

```prisma
model ConversationMetric {
  id                String   @id @default(uuid())
  tenantId          String
  conversationId    String
  intentType        String
  pipelineState     String
  responseTimeMs    Int
  tokensUsed        Int
  toolCallsMade     String[] // Array de nomes de tools
  wasEscalated      Boolean  @default(false)
  appointmentCreated Boolean @default(false)
  createdAt         DateTime @default(now())

  tenant       Tenant       @relation(fields: [tenantId], references: [id])
  conversation Conversation @relation(fields: [conversationId], references: [id])

  @@map("conversation_metrics")
}
```

#### 4.3 — Queue-based Processing (BullMQ)

O projeto já tem BullMQ instalado mas não está usando para processar mensagens.

Mover o processamento de mensagens para uma fila:

```typescript
// whatsapp.webhook.controller.ts → adiciona na fila
await this.messageQueue.add(
  'process-message',
  {
    from,
    text,
    phoneNumberId,
    pushName,
  },
  {
    delay: 3500, // subsitui o debounce manual
    jobId: `msg:${from}`, // garante 1 job por telefone
    removeOnComplete: true,
  },
);

// ai-agent.processor.ts (novo)
@Processor('messages')
export class AiAgentProcessor {
  @Process('process-message')
  async handle(job: Job) {
    // toda a lógica de executeProcess vai aqui
  }
}
```

**Benefícios:**

- Debounce nativo do BullMQ (removendo o `sleep(3500)` manual)
- Retry automático em caso de falha
- Visibilidade na fila (Bull Board)
- Escalável horizontalmente

#### 4.4 — Cache Invalidation Strategy

```typescript
// Quando o tenant atualizar suas configurações via API:
async updateTenantConfig(tenantId: string, data: any) {
  await this.prisma.tenant.update({ where: { id: tenantId }, data });
  // Invalida cache imediatamente
  await this.redis.del(`cache:tenant_full_config:${tenantId}`);
}
```

---

## DIAGRAMA DA ARQUITETURA PROPOSTA

```
┌─────────────────────────────────────────────────────────────────┐
│                        WhatsApp Webhook                         │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Content Guard Layer                           │
│  (Jailbreak, Spam, Ofensas → resposta direta sem LLM)          │
└──────────────────────────┬──────────────────────────────────────┘
                           │ PASS
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                Business Profile Resolver                         │
│  (Tenant → BusinessType → Profile com labels e pipeline)        │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│              Smart Intent Router (Híbrido)                       │
│  ┌──────────────┐    ┌──────────────────┐                       │
│  │ Heurísticas  │───▶│ Classificado?    │─── SIM ──▶ Intent     │
│  │ (0 tokens)   │    │                  │                       │
│  └──────────────┘    └───────┬──────────┘                       │
│                         NÃO │                                   │
│                              ▼                                  │
│                   ┌──────────────────┐                           │
│                   │ LLM Fallback     │──────────▶ Intent        │
│                   │ (gpt-4o-mini)    │                           │
│                   └──────────────────┘                           │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                   Machine Dispatcher                             │
│                                                                  │
│  ┌──────────┐  ┌──────────────┐  ┌───────────────┐              │
│  │  Sales   │  │  Management  │  │      FAQ      │              │
│  │ Machine  │  │   Machine    │  │   Machine     │              │
│  └────┬─────┘  └──────┬───────┘  └──────┬────────┘              │
│       │               │                 │                        │
│       ▼               ▼                 ▼                        │
│  ┌─────────────────────────────────────────────────────┐         │
│  │         Pipeline Manager (Profile-Aware)            │         │
│  │  Barbearia: GATHERING → PRESENTING → BOOKING        │         │
│  │  Clínica:   GATHERING → QUALIFYING → ... → BOOKING  │         │
│  │  Escritório: GATHERING → QUALIFYING → PRESENTING → B │        │
│  └─────────────────────────────────────────────────────┘         │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│             Dynamic Prompt Builder (Profile-Aware)               │
│  ┌────────────────────────────────────────────┐                  │
│  │ Labels dinâmicos: "barbearia"/"clínica"/etc │                 │
│  │ Instruções específicas do tipo de negócio    │                │
│  │ Pipeline adaptado ao BusinessProfile         │                │
│  └────────────────────────────────────────────┘                  │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                    LLM Provider (OpenAI/Gemini)                 │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                Response Validator + Post-processing              │
│  (Anti-alucinação, formatação WhatsApp, truncamento)            │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                       WhatsApp Sender                           │
└─────────────────────────────────────────────────────────────────┘
```

---

## ESTRUTURA DE ARQUIVOS PROPOSTA

```
src/ai-agent/
├── ai-agent.module.ts
├── ai-agent.controller.ts
├── ai-agent.service.ts               # Orquestrador principal
├── ai-prompt-builder.service.ts       # Montagem de prompts (refatorado)
├── ai-tool-executor.service.ts        # Execução de tools
├── pipeline-manager.service.ts        # Avaliação de estágio (refatorado)
│
├── guards/                            # [NOVO] Camada de defesa
│   ├── content-guard.service.ts       # Pré-filtro de mensagens
│   ├── response-validator.service.ts  # Pós-filtro de respostas
│   └── conversation-timeout.service.ts# Reset de conversas abandonadas
│
├── profiles/                          # [NOVO] Sistema de perfis de negócio
│   ├── business-profile.ts            # Interface do perfil
│   ├── profiles.registry.ts           # Registro de perfis por tipo
│   └── business-profile.resolver.ts   # Resolve perfil do tenant
│
├── router/
│   └── intent-router.service.ts       # Router híbrido (refatorado)
│
├── machines/
│   ├── machine.interface.ts
│   ├── sales.machine.ts
│   ├── management.machine.ts
│   └── faq.machine.ts
│
├── llm/
│   ├── llm-provider.interface.ts
│   ├── openai.provider.ts
│   └── gemini.provider.ts
│
├── types/                             # [NOVO] Tipagem forte
│   └── agent.types.ts
│
├── utils/                             # [NOVO] Utilitários compartilhados
│   └── context-window.util.ts
│
├── analytics/                         # [NOVO] Métricas
│   └── ai-analytics.service.ts
│
├── constants/
│   └── bot-dictionary.ts
│
└── dto/
    └── simulation.dto.ts
```

---

## SEQUÊNCIA DE IMPLEMENTAÇÃO RECOMENDADA

### Sprint 1 (Semana 1-2): Generalização

1. Criar `profiles/` com BusinessProfile, Registry e Resolver
2. Refatorar `buildIdentidade()`, `buildClinicInfo()` → usar profile
3. Adaptar Intent Router prompt para ser dinâmico
4. Adaptar PipelineManager para respeitar pipeline do profile
5. Testar com 3 business types diferentes (clínica, barbearia, escritório)

### Sprint 2 (Semana 2-3): Resiliência

1. Implementar ContentGuardService
2. Implementar ResponseValidatorService
3. Refatorar IntentRouter para híbrido (heurísticas + LLM)
4. Implementar ConversationTimeoutService
5. Adicionar testes e2e para cenários hostis

### Sprint 3 (Semana 3-4): Qualidade

1. Criar `types/agent.types.ts` e tipar todas as interfaces
2. Extrair `buildContextWindow` para utilitário
3. Condicionar debug a env var
4. Invalidação de cache ao atualizar tenant config
5. Refatorar duplicações entre as 3 machines

### Sprint 4 (Semana 4-5): Escalabilidade

1. Migrar processamento de mensagens para BullMQ
2. Implementar AI Analytics
3. Criar migration para ConversationMetric
4. Dashboard de métricas de IA
5. Testes de carga

---

## EXEMPLOS DE ADAPTAÇÃO POR TIPO DE NEGÓCIO

### Barbearia — Conversa Tipo

```
Cliente: Oi
IA: E aí! Beleza? 💈 Sou o Max, assistente da Barbearia Silva.
Qual seu nome pra eu registrar aqui?

Cliente: João
IA: Show, João! Quer dar uma olhada nos nossos serviços?
🔹 *Corte Masculino* — R$ 45 (30 min)
🔹 *Barba* — R$ 25 (20 min)
🔹 *Corte + Barba* — R$ 60 (45 min)
Qual te interessa?
```

### Clínica — Conversa Tipo

```
Cliente: Boa tarde
IA: Boa tarde! Seja bem-vindo à Clínica Edilson Oliveira Quiropraxia.
Sou a Olga, sua assistente virtual.
Antes de prosseguirmos, poderia me informar seu nome completo?

Cliente: Robson Oliveira
IA: Obrigada, Robson! É a sua primeira vez na nossa clínica?

Cliente: Sim
IA: Que bom recebê-lo! Qual a sua principal queixa?
Assim podemos direcionar melhor o atendimento.
```

### Escritório de Advocacia — Conversa Tipo

```
Cliente: Olá
IA: Olá! Bem-vindo ao Escritório Martins & Associados.
Sou o atendente virtual. Por gentileza, qual o seu nome completo?

Cliente: Carlos Eduardo Silva
IA: Sr. Carlos Eduardo, qual a área jurídica da sua necessidade?
📋 *Direito Trabalhista*
📋 *Direito Civil*
📋 *Direito Empresarial*
📋 *Direito de Família*
```

---

## O QUE NÃO MUDAR

- Estrutura base do NestJS (módulos, services, controllers)
- Schema Prisma existente (apenas adicionar, nunca remover)
- Interface `IAgentMachine` (apenas estender)
- Integração WhatsApp (webhook, sender)
- Sistema de Redis para estado
- Suporte dual OpenAI/Gemini

---

## MÉTRICAS DE SUCESSO

| Métrica                                    | Atual       | Meta |
| ------------------------------------------ | ----------- | ---- |
| Tipos de negócio suportados                | 1 (clínica) | 10+  |
| Mensagens hostis tratadas sem LLM          | 0%          | 80%+ |
| Chamadas LLM no router                     | 100%        | 30%  |
| Cobertura de tipos TypeScript no ai-agent/ | ~20%        | 90%+ |
| Tempo médio de resposta                    | ~5s         | ~3s  |
| Taxa de agendamentos concluídos pelo bot   | baseline    | +20% |
