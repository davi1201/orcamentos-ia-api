import { QuoteAnswerType } from '@prisma/client';
import type { CreateQuoteFlowTemplateDto } from '../dto/create-quote-flow-template.dto';

type PresetStep = CreateQuoteFlowTemplateDto['steps'][number];

const HVAC_STEPS: PresetStep[] = [
  {
    key: 'service_type',
    title: 'Servico principal',
    question:
      'Opa, tudo bem? Seja bem-vindo! Falo com quem? E me diga em que podemos lhe ajudar hoje. Voce precisa de instalacao, manutencao ou limpeza de ar-condicionado?',
    answerType: QuoteAnswerType.CHOICE,
    isRequired: true,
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
    isRequired: true,
    order: 1,
    transitions: [
      {
        targetStepKey: 'install_local_type',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'install_local_type',
    title: 'Instalacao - tipo de local',
    question:
      'Para instalacao, o local e casa, apartamento, sobrado, sala comercial ou pavilhao?',
    answerType: QuoteAnswerType.CHOICE,
    isRequired: true,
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
    isRequired: true,
    order: 3,
    transitions: [
      {
        targetStepKey: 'customer_full_name',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'install_apartment_floor_elevator',
    title: 'Instalacao em apartamento - acesso',
    question:
      'Qual andar do apartamento e existe elevador para facilitar o acesso?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 4,
    transitions: [
      {
        targetStepKey: 'customer_full_name',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'install_townhouse_wiring',
    title: 'Instalacao em sobrado - fiacao',
    question:
      'No sobrado ja existe fiacao pronta para o ar-condicionado nos pontos desejados?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 5,
    transitions: [
      {
        targetStepKey: 'customer_full_name',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'install_commercial_secure',
    title: 'Instalacao em sala comercial - seguranca',
    question:
      'A sala comercial fica em local seguro e de facil acesso para a equipe tecnica?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 6,
    transitions: [
      {
        targetStepKey: 'customer_full_name',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'install_warehouse_height_access',
    title: 'Instalacao em pavilhao - altura',
    question:
      'No pavilhao, o acesso ao ponto de instalacao e em altura? Se sim, qual altura aproximada?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 7,
    transitions: [
      {
        targetStepKey: 'customer_full_name',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'maintenance_problem_type',
    title: 'Manutencao - tipo de problema',
    question:
      'Entendi. Qual e o problema principal do ar-condicionado? Ele nao gela, faz barulho, vaza agua ou outro sintoma?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 8,
    transitions: [
      {
        targetStepKey: 'customer_full_name',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'cleaning_quantity_btus',
    title: 'Limpeza - quantidade e BTUs',
    question:
      'Perfeito. Para limpeza, me confirma quantos aparelhos sao e qual potencia (BTUs) de cada um.',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 9,
    transitions: [
      {
        targetStepKey: 'customer_full_name',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'customer_full_name',
    title: 'Dados - nome completo',
    question:
      'Perfeito! Agora preciso de alguns dados para seguir com seu atendimento. Qual e seu nome completo?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 10,
    transitions: [
      {
        targetStepKey: 'customer_cpf_cnpj',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'customer_cpf_cnpj',
    title: 'Dados - CPF ou CNPJ',
    question: 'Me informa seu CPF ou CNPJ para cadastro, por favor.',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 11,
    transitions: [
      {
        targetStepKey: 'customer_full_address',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'customer_full_address',
    title: 'Dados - endereco completo',
    question:
      'Agora me passa o endereco completo onde o servico sera realizado.',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 12,
    transitions: [
      {
        targetStepKey: 'payment_preference',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'payment_preference',
    title: 'Dados - forma de pagamento',
    question:
      'Por fim, qual forma de pagamento voce prefere? Pix, cartao de credito, cartao de debito ou dinheiro?',
    answerType: QuoteAnswerType.CHOICE,
    isRequired: true,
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

export function buildHvacQuoteFlowPreset(): CreateQuoteFlowTemplateDto {
  return {
    name: 'Fluxo HVAC - WhatsApp',
    version: 1,
    isActive: true,
    steps: HVAC_STEPS,
  };
}
