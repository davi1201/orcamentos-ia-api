import 'dotenv/config';
import {
  PipelineState,
  PrismaClient,
  QuestionType,
  QuoteAnswerType,
  SalesStrategy,
} from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

type StepOptionSeed = {
  label: string;
  value: string;
  order: number;
  nextStepKey?: string;
};

type StepSeed = {
  key: string;
  title: string;
  question: string;
  answerType: QuoteAnswerType;
  isRequired?: boolean;
  order: number;
  nextStepKey?: string;
  options?: StepOptionSeed[];
};

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL nao definido no ambiente atual.');
}

const pool = new Pool({
  connectionString: databaseUrl,
});

const prisma = new PrismaClient({
  adapter: new PrismaPg(pool as any),
});

const DEFAULT_TENANT_ID = '032fc160-93fb-4d43-9d0a-8600b7c9a0ef';

const HVAC_STEPS: StepSeed[] = [
  {
    key: 'service_type',
    title: 'Servico principal',
    question:
      'Opa, tudo bem? Seja bem-vindo! Falo com quem? E me diga em que podemos lhe ajudar hoje. Voce precisa de instalacao, manutencao ou limpeza de ar-condicionado?',
    answerType: QuoteAnswerType.CHOICE,
    order: 0,
    options: [
      {
        label: 'Instalacao (maquina nova ou usada)',
        value: 'instalacao',
        order: 0,
        nextStepKey: 'install_quantity_btus',
      },
      {
        label: 'Manutencao',
        value: 'manutencao',
        order: 1,
        nextStepKey: 'maintenance_problem_type',
      },
      {
        label: 'Limpeza',
        value: 'limpeza',
        order: 2,
        nextStepKey: 'cleaning_quantity_btus',
      },
    ],
  },
  {
    key: 'install_quantity_btus',
    title: 'Instalacao - quantidade e BTUs',
    question:
      'Perfeito! Me informa quantos aparelhos sao e qual potencia de cada um (BTUs).',
    answerType: QuoteAnswerType.TEXT,
    order: 1,
    nextStepKey: 'install_local_type',
  },
  {
    key: 'install_local_type',
    title: 'Instalacao - tipo de local',
    question:
      'Para instalacao, o local e casa, apartamento, sobrado, sala comercial ou pavilhao?',
    answerType: QuoteAnswerType.CHOICE,
    order: 2,
    options: [
      {
        label: 'Casa',
        value: 'casa',
        order: 0,
        nextStepKey: 'install_house_wiring',
      },
      {
        label: 'Apartamento',
        value: 'apartamento',
        order: 1,
        nextStepKey: 'install_apartment_floor_elevator',
      },
      {
        label: 'Sobrado',
        value: 'sobrado',
        order: 2,
        nextStepKey: 'install_townhouse_wiring',
      },
      {
        label: 'Sala comercial',
        value: 'sala_comercial',
        order: 3,
        nextStepKey: 'install_commercial_secure',
      },
      {
        label: 'Pavilhao',
        value: 'pavilhao',
        order: 4,
        nextStepKey: 'install_warehouse_height_access',
      },
    ],
  },
  {
    key: 'install_house_wiring',
    title: 'Instalacao em casa - fiacao',
    question:
      'No local da instalacao em casa, ja existe fiacao eletrica pronta para o ar-condicionado?',
    answerType: QuoteAnswerType.TEXT,
    order: 3,
    nextStepKey: 'customer_full_name',
  },
  {
    key: 'install_apartment_floor_elevator',
    title: 'Instalacao em apartamento - acesso',
    question:
      'Qual andar do apartamento e existe elevador para facilitar o acesso?',
    answerType: QuoteAnswerType.TEXT,
    order: 4,
    nextStepKey: 'customer_full_name',
  },
  {
    key: 'install_townhouse_wiring',
    title: 'Instalacao em sobrado - fiacao',
    question:
      'No sobrado ja existe fiacao pronta para o ar-condicionado nos pontos desejados?',
    answerType: QuoteAnswerType.TEXT,
    order: 5,
    nextStepKey: 'customer_full_name',
  },
  {
    key: 'install_commercial_secure',
    title: 'Instalacao em sala comercial - seguranca',
    question:
      'A sala comercial fica em local seguro e de facil acesso para a equipe tecnica?',
    answerType: QuoteAnswerType.TEXT,
    order: 6,
    nextStepKey: 'customer_full_name',
  },
  {
    key: 'install_warehouse_height_access',
    title: 'Instalacao em pavilhao - altura',
    question:
      'No pavilhao, o acesso ao ponto de instalacao e em altura? Se sim, qual altura aproximada?',
    answerType: QuoteAnswerType.TEXT,
    order: 7,
    nextStepKey: 'customer_full_name',
  },
  {
    key: 'maintenance_problem_type',
    title: 'Manutencao - tipo de problema',
    question:
      'Entendi. Qual e o problema principal do ar-condicionado? Ele nao gela, faz barulho, vaza agua ou outro sintoma?',
    answerType: QuoteAnswerType.TEXT,
    order: 8,
    nextStepKey: 'customer_full_name',
  },
  {
    key: 'cleaning_quantity_btus',
    title: 'Limpeza - quantidade e BTUs',
    question:
      'Perfeito. Para limpeza, me confirma quantos aparelhos sao e qual potencia (BTUs) de cada um.',
    answerType: QuoteAnswerType.TEXT,
    order: 9,
    nextStepKey: 'customer_full_name',
  },
  {
    key: 'customer_full_name',
    title: 'Dados - nome completo',
    question:
      'Perfeito! Agora preciso de alguns dados para seguir com seu atendimento. Qual e seu nome completo?',
    answerType: QuoteAnswerType.TEXT,
    order: 10,
    nextStepKey: 'customer_cpf_cnpj',
  },
  {
    key: 'customer_cpf_cnpj',
    title: 'Dados - CPF ou CNPJ',
    question: 'Me informa seu CPF ou CNPJ para cadastro, por favor.',
    answerType: QuoteAnswerType.TEXT,
    order: 11,
    nextStepKey: 'customer_full_address',
  },
  {
    key: 'customer_full_address',
    title: 'Dados - endereco completo',
    question:
      'Agora me passa o endereco completo onde o servico sera realizado.',
    answerType: QuoteAnswerType.TEXT,
    order: 12,
    nextStepKey: 'payment_preference',
  },
  {
    key: 'payment_preference',
    title: 'Dados - forma de pagamento',
    question:
      'Por fim, qual forma de pagamento voce prefere? Pix, cartao de credito, cartao de debito ou dinheiro?',
    answerType: QuoteAnswerType.CHOICE,
    order: 13,
    options: [
      {
        label: 'Pix',
        value: 'pix',
        order: 0,
      },
      {
        label: 'Cartao de credito',
        value: 'cartao_credito',
        order: 1,
      },
      {
        label: 'Cartao de debito',
        value: 'cartao_debito',
        order: 2,
      },
      {
        label: 'Dinheiro',
        value: 'dinheiro',
        order: 3,
      },
    ],
  },
];

async function seedTenantWorkflow(tenantId: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, name: true },
  });

  if (!tenant) {
    throw new Error(`Tenant nao encontrado: ${tenantId}`);
  }

  const result = await prisma.$transaction(async (tx) => {
    const aiConfig = await tx.aiConfig.upsert({
      where: { tenantId },
      create: {
        tenantId,
        tone: 'amigavel, consultivo e objetivo',
        welcomeMessage:
          'Opa, tudo bem? Seja bem-vindo! Falo com quem? E me diga em que podemos lhe ajudar!',
        askIfFirstTime: false,
        explainFirst: null,
        salesStrategy: SalesStrategy.CONSULTATIVE,
        allowPackages: false,
        allowSubscriptions: false,
        collectName: true,
        collectCpf: true,
        collectEmail: false,
        collectBirthDate: false,
        collectAddress: true,
        requireEntryLevel: false,
      },
      update: {
        tone: 'amigavel, consultivo e objetivo',
        welcomeMessage:
          'Opa, tudo bem? Seja bem-vindo! Falo com quem? E me diga em que podemos lhe ajudar!',
        askIfFirstTime: false,
        explainFirst: null,
        salesStrategy: SalesStrategy.CONSULTATIVE,
        allowPackages: false,
        allowSubscriptions: false,
        collectName: true,
        collectCpf: true,
        collectEmail: false,
        collectBirthDate: false,
        collectAddress: true,
        requireEntryLevel: false,
      },
      select: { id: true },
    });

    await tx.aiQuestion.deleteMany({ where: { aiConfigId: aiConfig.id } });

    const aiQuestions = [
      {
        text: 'Qual servico voce precisa agora? Instalacao, manutencao ou limpeza de ar-condicionado?',
        type: QuestionType.CHOICE,
        options: ['instalacao', 'manutencao', 'limpeza'],
        stage: PipelineState.QUALIFYING,
        order: 0,
        isRequired: true,
      },
      {
        text: 'Qual forma de pagamento voce prefere para este atendimento?',
        type: QuestionType.CHOICE,
        options: ['pix', 'cartao_credito', 'cartao_debito', 'dinheiro'],
        stage: PipelineState.BOOKING,
        order: 1,
        isRequired: true,
      },
    ];

    for (const question of aiQuestions) {
      await tx.aiQuestion.create({
        data: {
          aiConfigId: aiConfig.id,
          text: question.text,
          type: question.type,
          options: question.options,
          stage: question.stage,
          order: question.order,
          isRequired: question.isRequired,
        },
      });
    }

    await tx.quoteFlowTemplate.updateMany({
      where: { tenantId, isActive: true },
      data: { isActive: false },
    });

    const template = await tx.quoteFlowTemplate.create({
      data: {
        tenantId,
        name: 'Fluxo HVAC - WhatsApp',
        version: 1,
        isActive: true,
        steps: {
          create: HVAC_STEPS.map((step) => ({
            key: step.key,
            title: step.title,
            question: step.question,
            answerType: step.answerType,
            isRequired: step.isRequired ?? true,
            order: step.order,
            config: step.nextStepKey
              ? {
                  nextStepKey: step.nextStepKey,
                }
              : undefined,
            options:
              step.options && step.options.length > 0
                ? {
                    create: step.options.map((option) => ({
                      label: option.label,
                      value: option.value,
                      order: option.order,
                      metadata: option.nextStepKey
                        ? {
                            nextStepKey: option.nextStepKey,
                          }
                        : undefined,
                    })),
                  }
                : undefined,
          })),
        },
      },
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

    return {
      tenantName: tenant.name,
      aiConfigId: aiConfig.id,
      templateId: template.id,
      totalSteps: template.steps.length,
    };
  });

  return result;
}

async function main() {
  const tenantId = process.argv[2] || DEFAULT_TENANT_ID;

  const seeded = await seedTenantWorkflow(tenantId);
  console.log('[setup-hvac] Tenant:', tenantId);
  console.log('[setup-hvac] Nome:', seeded.tenantName);
  console.log('[setup-hvac] AiConfig:', seeded.aiConfigId);
  console.log('[setup-hvac] Template:', seeded.templateId);
  console.log('[setup-hvac] Steps:', seeded.totalSteps);
}

main()
  .catch((error) => {
    console.error('[setup-hvac] Falha ao configurar tenant HVAC');
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
