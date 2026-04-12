import { QuoteAnswerType } from '@prisma/client';
import type { CreateQuoteFlowTemplateDto } from '../dto/create-quote-flow-template.dto';

type PresetStep = CreateQuoteFlowTemplateDto['steps'][number];
type PresetField = NonNullable<CreateQuoteFlowTemplateDto['fields']>[number];

const INSTALLATION_STEPS: PresetStep[] = [
  {
    key: 'servico_desejado',
    title: 'Servico desejado',
    question:
      'Opa, tudo bem, seja bem vindo. Falo com quem? E em que podemos lhe ajudar hoje?',
    answerType: QuoteAnswerType.CHOICE,
    isRequired: true,
    order: 0,
    options: [
      {
        label: 'Instalacao',
        value: 'instalacao',
        order: 0,
        nextStepKey: 'instalacao_quantidade_potencias',
      },
      {
        label: 'Manutencao',
        value: 'manutencao',
        order: 1,
        nextStepKey: 'manutencao_problema',
      },
      {
        label: 'Limpeza',
        value: 'limpeza',
        order: 2,
        nextStepKey: 'limpeza_quantidade_potencias',
      },
    ],
  },
  {
    key: 'instalacao_quantidade_potencias',
    title: 'Instalacao: quantidade e potencias',
    question: 'Quantos ars sao para instalar e quais as potencias (BTUs)?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 1,
    transitions: [
      {
        targetStepKey: 'instalacao_formato_local',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'instalacao_formato_local',
    title: 'Instalacao: formato do local',
    question: 'Qual e o formato do local da instalacao?',
    answerType: QuoteAnswerType.CHOICE,
    isRequired: true,
    order: 2,
    options: [
      {
        label: 'Casa',
        value: 'casa',
        order: 0,
        nextStepKey: 'local_casa_condensadora',
      },
      {
        label: 'Apartamento',
        value: 'apartamento',
        order: 1,
        nextStepKey: 'local_apartamento_laje_rapel',
      },
      {
        label: 'Sobrado',
        value: 'sobrado',
        order: 2,
        nextStepKey: 'local_sobrado_infra',
      },
      {
        label: 'Sala comercial',
        value: 'sala_comercial',
        order: 3,
        nextStepKey: 'local_sala_comercial_infra',
      },
      {
        label: 'Pavilhao',
        value: 'pavilhao',
        order: 4,
        nextStepKey: 'local_pavilhao_altura_infra',
      },
    ],
  },
  {
    key: 'local_casa_condensadora',
    title: 'Casa: local da condensadora',
    question: 'Condensadora pe no chao (terreo), no 2 piso ou no telhado?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 3,
    transitions: [
      {
        targetStepKey: 'resumo_instalacao',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'local_apartamento_laje_rapel',
    title: 'Apartamento: laje ou rapel',
    question: 'Tem laje/area tecnica ou precisa de rapel/cadeirinha?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 4,
    transitions: [
      {
        targetStepKey: 'resumo_instalacao',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'local_sobrado_infra',
    title: 'Sobrado: infraestrutura existente',
    question:
      'Ja tem a infraestrutura passada? A instalacao e no andar terreo?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 5,
    transitions: [
      {
        targetStepKey: 'resumo_instalacao',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'local_sala_comercial_infra',
    title: 'Sala comercial: local e infraestrutura',
    question: 'Ja tem o local das maquinas com a infraestrutura passada?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 6,
    transitions: [
      {
        targetStepKey: 'resumo_instalacao',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'local_pavilhao_altura_infra',
    title: 'Pavilhao: altura e infraestrutura',
    question: 'Instalacao ate 3m ou superior? Tem infraestrutura ou tudo novo?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 7,
    transitions: [
      {
        targetStepKey: 'resumo_instalacao',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'resumo_instalacao',
    title: 'Confirmacao do resumo',
    question:
      'Confirmando: instalacoes, potencias, condicao e local. Esta tudo certo?',
    answerType: QuoteAnswerType.CHOICE,
    isRequired: true,
    order: 8,
    options: [
      {
        label: 'Isso ai, pode seguir',
        value: 'confirmar_resumo',
        order: 0,
        nextStepKey: 'dados_nome_completo',
      },
      {
        label: 'Quero ajustar informacoes',
        value: 'ajustar_resumo',
        order: 1,
        nextStepKey: 'instalacao_formato_local',
      },
    ],
  },
  {
    key: 'manutencao_problema',
    title: 'Manutencao: problema informado',
    question: 'Qual seria o problema? Ex: liga mas nao gela, ou nem liga...',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 9,
    transitions: [
      {
        targetStepKey: 'dados_nome_completo',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'limpeza_quantidade_potencias',
    title: 'Limpeza: quantidade e potencias',
    question:
      'Precisa de limpeza/higienizacao de quantos ars e quais potencias?',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 10,
    transitions: [
      {
        targetStepKey: 'dados_nome_completo',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'dados_nome_completo',
    title: 'Nome do cliente',
    question: 'Para agendamento, me informe seu nome completo.',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 11,
    transitions: [
      {
        targetStepKey: 'dados_cpf_cnpj',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'dados_cpf_cnpj',
    title: 'CPF ou CNPJ',
    question: 'Agora me informe CPF ou CNPJ.',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 12,
    transitions: [
      {
        targetStepKey: 'dados_endereco_completo',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'dados_endereco_completo',
    title: 'Endereco da instalacao',
    question: 'Me passe o endereco completo da instalacao.',
    answerType: QuoteAnswerType.LOCATION,
    isRequired: true,
    order: 13,
    config: {
      collectAfterQuoteStatus: 'APPROVED',
      requiresApproval: true,
    },
    transitions: [
      {
        targetStepKey: 'dados_forma_pagamento',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'dados_forma_pagamento',
    title: 'Forma de pagamento',
    question: 'Qual forma de pagamento voce prefere?',
    answerType: QuoteAnswerType.CHOICE,
    isRequired: true,
    order: 14,
    config: {
      collectAfterQuoteStatus: 'APPROVED',
      requiresApproval: true,
    },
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
    transitions: [
      {
        targetStepKey: 'confirmacao_gerar_orcamento',
        conditionType: 'ALWAYS',
        priority: 0,
      },
    ],
  },
  {
    key: 'confirmacao_gerar_orcamento',
    title: 'Confirmacao para gerar orcamento',
    question:
      'Perfeito! Recebi seus dados. Posso gerar e enviar o previo orcamento agora?',
    answerType: QuoteAnswerType.BOOLEAN,
    isRequired: true,
    order: 15,
    transitions: [
      {
        targetStepKey: 'dados_nome_completo',
        conditionType: 'BOOLEAN_FALSE',
        priority: 1,
      },
    ],
  },
];

const INSTALLATION_FIELDS: PresetField[] = [
  {
    key: 'servico_desejado',
    label: 'Servico desejado',
    answerType: QuoteAnswerType.CHOICE,
    isRequired: true,
    order: 0,
    sourceStepKey: 'servico_desejado',
  },
  {
    key: 'instalacao_quantidade_potencias',
    label: 'Instalacao: quantidade e potencias',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 1,
    sourceStepKey: 'instalacao_quantidade_potencias',
    dependencies: [
      {
        dependsOnFieldKey: 'servico_desejado',
        conditionType: 'FIELD_EQUALS',
        expectedValue: 'instalacao',
      },
    ],
  },
  {
    key: 'instalacao_formato_local',
    label: 'Instalacao: formato do local',
    answerType: QuoteAnswerType.CHOICE,
    isRequired: true,
    order: 2,
    sourceStepKey: 'instalacao_formato_local',
    dependencies: [
      {
        dependsOnFieldKey: 'servico_desejado',
        conditionType: 'FIELD_EQUALS',
        expectedValue: 'instalacao',
      },
    ],
  },
  {
    key: 'local_casa_condensadora',
    label: 'Casa: local da condensadora',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 3,
    sourceStepKey: 'local_casa_condensadora',
    dependencies: [
      {
        dependsOnFieldKey: 'instalacao_formato_local',
        conditionType: 'FIELD_EQUALS',
        expectedValue: 'casa',
      },
    ],
  },
  {
    key: 'local_apartamento_laje_rapel',
    label: 'Apartamento: laje ou rapel',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 4,
    sourceStepKey: 'local_apartamento_laje_rapel',
    dependencies: [
      {
        dependsOnFieldKey: 'instalacao_formato_local',
        conditionType: 'FIELD_EQUALS',
        expectedValue: 'apartamento',
      },
    ],
  },
  {
    key: 'local_sobrado_infra',
    label: 'Sobrado: infraestrutura',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 5,
    sourceStepKey: 'local_sobrado_infra',
    dependencies: [
      {
        dependsOnFieldKey: 'instalacao_formato_local',
        conditionType: 'FIELD_EQUALS',
        expectedValue: 'sobrado',
      },
    ],
  },
  {
    key: 'local_sala_comercial_infra',
    label: 'Sala comercial: local e infraestrutura',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 6,
    sourceStepKey: 'local_sala_comercial_infra',
    dependencies: [
      {
        dependsOnFieldKey: 'instalacao_formato_local',
        conditionType: 'FIELD_EQUALS',
        expectedValue: 'sala_comercial',
      },
    ],
  },
  {
    key: 'local_pavilhao_altura_infra',
    label: 'Pavilhao: altura e infraestrutura',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 7,
    sourceStepKey: 'local_pavilhao_altura_infra',
    dependencies: [
      {
        dependsOnFieldKey: 'instalacao_formato_local',
        conditionType: 'FIELD_EQUALS',
        expectedValue: 'pavilhao',
      },
    ],
  },
  {
    key: 'resumo_instalacao',
    label: 'Confirmacao do resumo',
    answerType: QuoteAnswerType.CHOICE,
    isRequired: true,
    order: 8,
    sourceStepKey: 'resumo_instalacao',
    dependencies: [
      {
        dependsOnFieldKey: 'servico_desejado',
        conditionType: 'FIELD_EQUALS',
        expectedValue: 'instalacao',
      },
    ],
  },
  {
    key: 'manutencao_problema',
    label: 'Manutencao: problema informado',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 9,
    sourceStepKey: 'manutencao_problema',
    dependencies: [
      {
        dependsOnFieldKey: 'servico_desejado',
        conditionType: 'FIELD_EQUALS',
        expectedValue: 'manutencao',
      },
    ],
  },
  {
    key: 'limpeza_quantidade_potencias',
    label: 'Limpeza: quantidade e potencias',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 10,
    sourceStepKey: 'limpeza_quantidade_potencias',
    dependencies: [
      {
        dependsOnFieldKey: 'servico_desejado',
        conditionType: 'FIELD_EQUALS',
        expectedValue: 'limpeza',
      },
    ],
  },
  {
    key: 'dados_nome_completo',
    label: 'Nome completo',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 11,
    sourceStepKey: 'dados_nome_completo',
  },
  {
    key: 'dados_cpf_cnpj',
    label: 'CPF ou CNPJ',
    answerType: QuoteAnswerType.TEXT,
    isRequired: true,
    order: 12,
    sourceStepKey: 'dados_cpf_cnpj',
  },
  {
    key: 'dados_endereco_completo',
    label: 'Endereco completo',
    answerType: QuoteAnswerType.LOCATION,
    isRequired: true,
    order: 13,
    sourceStepKey: 'dados_endereco_completo',
    config: {
      collectAfterQuoteStatus: 'APPROVED',
      requiresApproval: true,
    },
  },
  {
    key: 'dados_forma_pagamento',
    label: 'Forma de pagamento',
    answerType: QuoteAnswerType.CHOICE,
    isRequired: true,
    order: 14,
    sourceStepKey: 'dados_forma_pagamento',
    config: {
      collectAfterQuoteStatus: 'APPROVED',
      requiresApproval: true,
    },
  },
  {
    key: 'confirmacao_gerar_orcamento',
    label: 'Confirmacao para gerar orcamento',
    answerType: QuoteAnswerType.BOOLEAN,
    isRequired: true,
    order: 15,
    sourceStepKey: 'confirmacao_gerar_orcamento',
  },
];

export function buildInstallationQuoteFlowPreset(): CreateQuoteFlowTemplateDto {
  return {
    name: 'Roteiro Exemplo - Instalacao (Fluxograma)',
    version: 1,
    isActive: true,
    entryStepKey: 'servico_desejado',
    steps: INSTALLATION_STEPS,
    fields: INSTALLATION_FIELDS,
  };
}
