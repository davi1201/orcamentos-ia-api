import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import 'dotenv/config';

type SuggestionCategory =
  | 'PAYMENT_METHODS'
  | 'WORK_METHOD'
  | 'DISCOUNTS'
  | 'INSURANCE'
  | 'GENERAL';

type FaqSuggestionSeed = {
  category: SuggestionCategory;
  question: string;
};

async function main() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  });
  const adapter = new PrismaPg(pool as any);
  const prisma = new PrismaClient({ adapter });

  console.log('🌱 Seeding global payment methods...');

  const methods = [
    { id: 'pix', name: 'Pix', isSystem: true },
    { id: 'credit-card', name: 'Cartao de Credito', isSystem: true },
    { id: 'debit-card', name: 'Cartao de Debito', isSystem: true },
    { id: 'cash', name: 'Dinheiro', isSystem: true },
    { id: 'package', name: 'Pacote', isSystem: true },
  ];

  try {
    for (const method of methods) {
      await prisma.paymentMethod.upsert({
        where: { id: method.id },
        create: method,
        update: {
          name: method.name,
          isSystem: method.isSystem,
        },
      });
    }
    console.log('✅ Seed de metodos de pagamento finalizado!');

    console.log('🌱 Seeding business types para climatizacao...');

    const businessTypes = [
      {
        value: 'instalacao_ar_condicionado',
        name: 'Instalacao de Ar-Condicionado',
        description: 'Instalacao de equipamentos split, multi-split e VRF',
        category: 'Climatizacao',
      },
      {
        value: 'manutencao_ar_condicionado',
        name: 'Manutencao de Ar-Condicionado',
        description:
          'Manutencao preventiva e corretiva de sistemas de climatizacao',
        category: 'Climatizacao',
      },
      {
        value: 'limpeza_higienizacao_ar',
        name: 'Limpeza e Higienizacao de Ar-Condicionado',
        description:
          'Limpeza tecnica de evaporadora, condensadora, bandeja e filtros',
        category: 'Climatizacao',
      },
      {
        value: 'pmoc_laudo',
        name: 'PMOC e Laudo Tecnico',
        description:
          'Plano de manutencao, operacao e controle com laudo tecnico',
        category: 'Climatizacao',
      },
      {
        value: 'infraestrutura_climatizacao',
        name: 'Infraestrutura para Climatizacao',
        description:
          'Projeto e preparacao de ponto eletrico, dreno e tubulacao',
        category: 'Climatizacao',
      },
      {
        value: 'contrato_recorrente_climatizacao',
        name: 'Contrato Recorrente de Manutencao',
        description: 'Planos mensais e trimestrais para empresas e condominios',
        category: 'Climatizacao',
      },
      {
        value: 'outro',
        name: 'Outro',
        description: 'Meu negocio nao esta na lista',
        category: 'Outros',
      },
    ];

    const categoryProfiles: Record<
      string,
      {
        slug: string;
        establishmentLabel: string;
        article: string;
        professionalLabel: string;
        serviceLabel: string;
        appointmentLabel: string;
        defaultTone: string;
        activePipelineStages: string[];
        contextInstructions: string;
      }
    > = {
      Climatizacao: {
        slug: 'hvac',
        establishmentLabel: 'empresa',
        article: 'a',
        professionalLabel: 'tecnico',
        serviceLabel: 'servico',
        appointmentLabel: 'visita tecnica',
        defaultTone: 'consultivo e objetivo',
        activePipelineStages: [
          'GATHERING',
          'QUALIFYING',
          'PRESENTING',
          'BOOKING',
        ],
        contextInstructions:
          'Se houver duvida sobre BTU ou infraestrutura, ofereca visita tecnica.\n' +
          'Evite respostas vagas para seguranca: informe limites e necessidade de analise no local.\n' +
          'Para casos de pane total ou vazamento, priorize horarios mais proximos.',
      },
      Outros: {
        slug: 'generic',
        establishmentLabel: 'empresa',
        article: 'a',
        professionalLabel: 'profissional',
        serviceLabel: 'servico',
        appointmentLabel: 'agendamento',
        defaultTone: 'amigavel e profissional',
        activePipelineStages: ['GATHERING', 'PRESENTING', 'BOOKING'],
        contextInstructions: '',
      },
    };

    const typeOverrides: Record<
      string,
      Partial<(typeof categoryProfiles)[string]>
    > = {
      pmoc_laudo: {
        slug: 'pmoc',
        serviceLabel: 'laudo',
        appointmentLabel: 'vistoria tecnica',
      },
      infraestrutura_climatizacao: {
        slug: 'infra',
        serviceLabel: 'projeto',
        appointmentLabel: 'visita tecnica',
        activePipelineStages: [
          'GATHERING',
          'QUALIFYING',
          'EDUCATING',
          'PRESENTING',
          'BOOKING',
        ],
      },
      contrato_recorrente_climatizacao: {
        slug: 'contract',
        appointmentLabel: 'visita programada',
      },
    };

    const categories = Array.from(
      new Set(businessTypes.map((businessType) => businessType.category)),
    );

    for (const categoryName of categories) {
      const category = await prisma.businessCategory.upsert({
        where: { name: categoryName },
        update: {},
        create: { name: categoryName },
      });

      const typesInCategory = businessTypes.filter(
        (businessType) => businessType.category === categoryName,
      );

      for (const type of typesInCategory) {
        const categoryProfile =
          categoryProfiles[categoryName] || categoryProfiles['Outros'];
        const override = typeOverrides[type.value] || {};
        const profile = { ...categoryProfile, ...override };

        await prisma.businessType.upsert({
          where: { name: type.name },
          create: {
            name: type.name,
            description: type.description,
            categoryId: category.id,
            slug: profile.slug,
            establishmentLabel: profile.establishmentLabel,
            article: profile.article,
            professionalLabel: profile.professionalLabel,
            serviceLabel: profile.serviceLabel,
            appointmentLabel: profile.appointmentLabel,
            defaultTone: profile.defaultTone,
            activePipelineStages: profile.activePipelineStages,
            contextInstructions: profile.contextInstructions,
          },
          update: {
            description: type.description,
            categoryId: category.id,
            slug: profile.slug,
            establishmentLabel: profile.establishmentLabel,
            article: profile.article,
            professionalLabel: profile.professionalLabel,
            serviceLabel: profile.serviceLabel,
            appointmentLabel: profile.appointmentLabel,
            defaultTone: profile.defaultTone,
            activePipelineStages: profile.activePipelineStages,
            contextInstructions: profile.contextInstructions,
          },
        });
      }
    }

    console.log('✅ Seed de categorias e tipos de negocio finalizado!');

    console.log('🌱 Seeding perguntas sugeridas de FAQ por tipo de negocio...');

    const faqSuggestionTemplatesByCategory: Record<
      string,
      FaqSuggestionSeed[]
    > = {
      Climatizacao: [
        {
          category: 'PAYMENT_METHODS',
          question: 'Quais formas de pagamento voces aceitam?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Como funciona a visita tecnica antes da instalacao?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Vocês fazem dimensionamento de BTU no local?',
        },
        {
          category: 'DISCOUNTS',
          question: 'Existe desconto para mais de um equipamento?',
        },
        {
          category: 'GENERAL',
          question: 'Qual o prazo medio para instalacao?',
        },
        {
          category: 'GENERAL',
          question: 'Qual a area de atendimento de voces?',
        },
        {
          category: 'GENERAL',
          question: 'Vocês atendem urgencia?',
        },
      ],
      Outros: [
        {
          category: 'PAYMENT_METHODS',
          question: 'Quais formas de pagamento voces aceitam?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Como funciona o atendimento de voces?',
        },
        {
          category: 'DISCOUNTS',
          question: 'Vocês oferecem desconto para pacote?',
        },
        {
          category: 'GENERAL',
          question: 'Quais sao os horarios disponiveis?',
        },
      ],
    };

    const faqSuggestionOverridesByTypeValue: Record<
      string,
      FaqSuggestionSeed[]
    > = {
      instalacao_ar_condicionado: [
        {
          category: 'WORK_METHOD',
          question: 'Vocês instalam em apartamento e casa?',
        },
        {
          category: 'WORK_METHOD',
          question: 'O material da instalacao ja esta incluso?',
        },
      ],
      manutencao_ar_condicionado: [
        {
          category: 'WORK_METHOD',
          question: 'Vocês recarregam gas refrigerante?',
        },
        {
          category: 'GENERAL',
          question: 'Qual a periodicidade recomendada de manutencao?',
        },
      ],
      limpeza_higienizacao_ar: [
        {
          category: 'WORK_METHOD',
          question: 'A limpeza inclui evaporadora e condensadora?',
        },
        {
          category: 'GENERAL',
          question: 'Em quanto tempo a higienizacao fica pronta?',
        },
      ],
      pmoc_laudo: [
        {
          category: 'WORK_METHOD',
          question: 'Vocês emitem laudo tecnico e ART quando necessario?',
        },
        {
          category: 'GENERAL',
          question: 'Vocês atendem exigencias de fiscalizacao sanitaria?',
        },
      ],
      infraestrutura_climatizacao: [
        {
          category: 'WORK_METHOD',
          question: 'Vocês fazem passagem de tubulacao e dreno?',
        },
        {
          category: 'GENERAL',
          question: 'Vocês fazem visita para avaliar infraestrutura?',
        },
      ],
      contrato_recorrente_climatizacao: [
        {
          category: 'WORK_METHOD',
          question: 'Vocês oferecem contrato mensal para empresas?',
        },
        {
          category: 'DISCOUNTS',
          question: 'Existe condicao especial para contrato recorrente?',
        },
      ],
    };

    const typeValueByName = new Map(
      businessTypes.map((businessType) => [
        businessType.name,
        businessType.value,
      ]),
    );

    const allBusinessTypes = await prisma.businessType.findMany({
      include: { category: true },
      orderBy: { name: 'asc' },
    });

    for (const businessType of allBusinessTypes) {
      const categoryName = businessType.category?.name || 'Outros';
      const categoryTemplates =
        faqSuggestionTemplatesByCategory[categoryName] ||
        faqSuggestionTemplatesByCategory['Outros'];

      const typeValue = typeValueByName.get(businessType.name) || 'outro';
      const typeOverrides = faqSuggestionOverridesByTypeValue[typeValue] || [];

      const mergedSuggestions = [...categoryTemplates, ...typeOverrides];
      const dedupedSuggestions = mergedSuggestions.filter(
        (item, index, arr) =>
          arr.findIndex((candidate) => candidate.question === item.question) ===
          index,
      );

      for (const [index, suggestion] of dedupedSuggestions.entries()) {
        await prisma.faqQuestionSuggestion.upsert({
          where: {
            businessTypeId_question: {
              businessTypeId: businessType.id,
              question: suggestion.question,
            },
          },
          create: {
            businessTypeId: businessType.id,
            category: suggestion.category,
            question: suggestion.question,
            order: index,
            isActive: true,
          },
          update: {
            category: suggestion.category,
            order: index,
            isActive: true,
          },
        });
      }
    }

    console.log('✅ Seed de sugestoes de FAQ finalizado!');
    console.log('✨ Seed completo com sucesso!');
  } catch (error) {
    console.error('❌ Erro no seed:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main();
