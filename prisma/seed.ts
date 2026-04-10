import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import 'dotenv/config';

async function main() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  });
  const adapter = new PrismaPg(pool as any);
  const prisma = new PrismaClient({ adapter });

  console.log('🌱 Seeding global payment methods...');

  const methods = [
    { id: 'pix', name: 'Pix', isSystem: true },
    { id: 'credit-card', name: 'Cartão de Crédito', isSystem: true },
    { id: 'debit-card', name: 'Cartão de Débito', isSystem: true },
    { id: 'cash', name: 'Dinheiro', isSystem: true },
    { id: 'package', name: 'Pacote', isSystem: true },
  ];

  try {
    for (const method of methods) {
      await prisma.paymentMethod.upsert({
        where: { id: method.id },
        create: {
          id: method.id,
          name: method.name,
          isSystem: method.isSystem,
        },
        update: {
          name: method.name,
          isSystem: method.isSystem,
        },
      });
    }
    console.log('✅ Seed de métodos de pagamento finalizado!');

    console.log('🌱 Seeding business types...');
    const businessTypes = [
      // ── Saúde ────────────────────────────────────────────────────────
      {
        value: 'clinica_medica',
        name: 'Clínica Médica',
        description: 'Consultas, exames e procedimentos médicos',
        category: 'Saúde',
      },
      {
        value: 'odontologia',
        name: 'Odontologia',
        description: 'Dentistas, ortodontia e estética bucal',
        category: 'Saúde',
      },
      {
        value: 'psicologia',
        name: 'Psicologia / Terapia',
        description: 'Consultas, terapias e acompanhamento psicológico',
        category: 'Saúde',
      },
      {
        value: 'fisioterapia',
        name: 'Fisioterapia',
        description: 'Reabilitação física, pilates e RPG',
        category: 'Saúde',
      },
      {
        value: 'nutricao',
        name: 'Nutrição',
        description: 'Consultas nutricionais e acompanhamento alimentar',
        category: 'Saúde',
      },
      {
        value: 'fonoaudiologia',
        name: 'Fonoaudiologia',
        description: 'Terapia da fala, voz e audição',
        category: 'Saúde',
      },
      {
        value: 'oftalmologia',
        name: 'Oftalmologia',
        description: 'Consultas, exames de visão e cirurgias oculares',
        category: 'Saúde',
      },
      {
        value: 'dermatologia',
        name: 'Dermatologia',
        description:
          'Tratamentos de pele, laser e procedimentos estéticos médicos',
        category: 'Saúde',
      },
      {
        value: 'veterinaria',
        name: 'Veterinária',
        description: 'Consultas, vacinas e procedimentos para pets',
        category: 'Saúde',
      },

      // ── Beleza & Estética ────────────────────────────────────────────
      {
        value: 'salao_beleza',
        name: 'Salão de Beleza',
        description: 'Cabelo, manicure, pedicure e maquiagem',
        category: 'Beleza',
      },
      {
        value: 'barbearia',
        name: 'Barbearia',
        description: 'Corte, barba e tratamentos masculinos',
        category: 'Beleza',
      },
      {
        value: 'estetica',
        name: 'Clínica de Estética',
        description: 'Tratamentos faciais, corporais e depilação',
        category: 'Beleza',
      },
      {
        value: 'tatuagem',
        name: 'Estúdio de Tatuagem',
        description: 'Tattoos, piercings e arte corporal',
        category: 'Beleza',
      },
      {
        value: 'spa',
        name: 'Spa & Massagem',
        description: 'Massagens, relaxamento e bem-estar',
        category: 'Beleza',
      },
      {
        value: 'sobrancelha',
        name: 'Studio de Sobrancelha',
        description: 'Design, micropigmentação e brow lamination',
        category: 'Beleza',
      },
      {
        value: 'podologia',
        name: 'Podologia',
        description: 'Cuidados com os pés e unhas',
        category: 'Beleza',
      },

      // ── Fitness & Bem-estar ──────────────────────────────────────────
      {
        value: 'personal',
        name: 'Personal Trainer',
        description: 'Treinos personalizados e avaliações físicas',
        category: 'Fitness',
      },
      {
        value: 'yoga',
        name: 'Yoga / Meditação',
        description: 'Aulas de yoga, meditação e mindfulness',
        category: 'Fitness',
      },
      {
        value: 'pilates',
        name: 'Pilates',
        description: 'Aulas individuais e em grupo de pilates',
        category: 'Fitness',
      },
      {
        value: 'crossfit',
        name: 'CrossFit / Funcional',
        description: 'Treinos funcionais e de alta intensidade',
        category: 'Fitness',
      },
      {
        value: 'natacao',
        name: 'Natação / Hidroginástica',
        description: 'Aulas de natação e atividades aquáticas',
        category: 'Fitness',
      },

      // ── Educação & Consultoria ───────────────────────────────────────
      {
        value: 'aulas_particulares',
        name: 'Aulas Particulares',
        description: 'Reforço escolar, idiomas e preparatório',
        category: 'Educação',
      },
      {
        value: 'musica',
        name: 'Escola de Música',
        description: 'Aulas de instrumentos, canto e teoria musical',
        category: 'Educação',
      },
      {
        value: 'advocacia',
        name: 'Advocacia',
        description: 'Consultas jurídicas e assessoria legal',
        category: 'Consultoria',
      },
      {
        value: 'contabilidade',
        name: 'Contabilidade',
        description: 'Consultas contábeis e assessoria fiscal',
        category: 'Consultoria',
      },
      {
        value: 'coaching',
        name: 'Coaching / Mentoria',
        description: 'Sessões de coaching profissional e pessoal',
        category: 'Consultoria',
      },
      {
        value: 'arquitetura',
        name: 'Arquitetura / Design',
        description: 'Projetos, visitas técnicas e consultorias',
        category: 'Consultoria',
      },

      // ── Outros ──────────────────────────────────────────────────────
      {
        value: 'fotografia',
        name: 'Fotografia / Vídeo',
        description: 'Ensaios fotográficos e produções audiovisuais',
        category: 'Outros',
      },
      {
        value: 'manutencao',
        name: 'Manutenção & Reparos',
        description: 'Serviços elétricos, encanamento e reformas',
        category: 'Outros',
      },
      {
        value: 'outro',
        name: 'Outro',
        description: 'Meu negócio não está na lista',
        category: 'Outros',
      },
    ];

    // Business profile defaults por categoria (usados quando o tipo específico não tem override)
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
      Saúde: {
        slug: 'health',
        establishmentLabel: 'clínica',
        article: 'a',
        professionalLabel: 'profissional',
        serviceLabel: 'procedimento',
        appointmentLabel: 'consulta',
        defaultTone: 'educativo e empático',
        activePipelineStages: [
          'GATHERING',
          'QUALIFYING',
          'EDUCATING',
          'PRESENTING',
          'BOOKING',
        ],
        contextInstructions:
          'Nunca dê diagnósticos médicos. Oriente sempre a buscar avaliação presencial.\nSe o cliente relatar dor ou urgência, priorize o agendamento mais próximo disponível.\nUse linguagem acessível, evite jargões técnicos excessivos.',
      },
      Beleza: {
        slug: 'beauty',
        establishmentLabel: 'salão',
        article: 'o',
        professionalLabel: 'profissional',
        serviceLabel: 'serviço',
        appointmentLabel: 'horário',
        defaultTone: 'descontraído e simpático',
        activePipelineStages: ['GATHERING', 'PRESENTING', 'BOOKING'],
        contextInstructions:
          'Seja objetivo e ágil. Clientes de beleza valorizam praticidade.\nSe o cliente pedir sugestão, recomende os serviços mais populares.',
      },
      Fitness: {
        slug: 'fitness',
        establishmentLabel: 'estúdio',
        article: 'o',
        professionalLabel: 'personal',
        serviceLabel: 'treino',
        appointmentLabel: 'sessão',
        defaultTone: 'energético e motivador',
        activePipelineStages: ['GATHERING', 'PRESENTING', 'BOOKING'],
        contextInstructions:
          'Se o cliente mencionar lesão, sugira acompanhamento profissional antes.\nIncentive o cliente de forma positiva.',
      },
      Educação: {
        slug: 'education',
        establishmentLabel: 'escola',
        article: 'a',
        professionalLabel: 'professor',
        serviceLabel: 'aula',
        appointmentLabel: 'aula',
        defaultTone: 'amigável e motivador',
        activePipelineStages: [
          'GATHERING',
          'QUALIFYING',
          'PRESENTING',
          'BOOKING',
        ],
        contextInstructions:
          'Pergunte o nível do aluno se for relevante para o serviço.\nSeja encorajador e mostre os benefícios do aprendizado.',
      },
      Consultoria: {
        slug: 'consulting',
        establishmentLabel: 'consultoria',
        article: 'a',
        professionalLabel: 'consultor',
        serviceLabel: 'consultoria',
        appointmentLabel: 'reunião',
        defaultTone: 'profissional e consultivo',
        activePipelineStages: [
          'GATHERING',
          'QUALIFYING',
          'PRESENTING',
          'BOOKING',
        ],
        contextInstructions:
          'Entenda a necessidade do cliente antes de sugerir serviços.\nUse tom empresarial e objetivo.',
      },
      Outros: {
        slug: 'generic',
        establishmentLabel: 'estabelecimento',
        article: 'o',
        professionalLabel: 'profissional',
        serviceLabel: 'serviço',
        appointmentLabel: 'agendamento',
        defaultTone: 'amigável e profissional',
        activePipelineStages: ['GATHERING', 'PRESENTING', 'BOOKING'],
        contextInstructions: '',
      },
    };

    // Overrides específicos por tipo (value) — apenas para tipos que diferem do padrão da categoria
    const typeOverrides: Record<
      string,
      Partial<(typeof categoryProfiles)[string]>
    > = {
      barbearia: {
        slug: 'barbershop',
        establishmentLabel: 'barbearia',
        article: 'a',
        professionalLabel: 'barbeiro',
        appointmentLabel: 'horário',
        defaultTone: 'descontraído e direto',
        contextInstructions:
          'Seja informal e objetivo. Cliente de barbearia quer agilidade.\nSe o profissional tiver apelido, use-o naturalmente.',
      },
      advocacia: {
        slug: 'legal',
        establishmentLabel: 'escritório',
        article: 'o',
        professionalLabel: 'advogado',
        serviceLabel: 'consulta jurídica',
        appointmentLabel: 'reunião',
        defaultTone: 'formal e profissional',
        activePipelineStages: [
          'GATHERING',
          'QUALIFYING',
          'PRESENTING',
          'BOOKING',
        ],
        contextInstructions:
          'Nunca forneça aconselhamento jurídico. Apenas agende consultas.\nTrate por "Sr./Sra." quando conhecer o nome do cliente.\nUse linguagem formal e correta.',
      },
      veterinaria: {
        slug: 'pets',
        establishmentLabel: 'clínica veterinária',
        professionalLabel: 'veterinário(a)',
        serviceLabel: 'atendimento',
        appointmentLabel: 'consulta',
        contextInstructions:
          'Pergunte o nome e tipo do pet quando relevante.\nSe o cliente relatar que o pet está doente, priorize o atendimento.',
      },
      spa: {
        slug: 'spa',
        establishmentLabel: 'spa',
        appointmentLabel: 'sessão',
        defaultTone: 'calmo e acolhedor',
      },
      estetica: {
        slug: 'aesthetics',
        establishmentLabel: 'clínica de estética',
        article: 'a',
        appointmentLabel: 'sessão',
      },
    };

    const categories = Array.from(
      new Set(businessTypes.map((b) => b.category)),
    );

    for (const catName of categories) {
      const category = await prisma.businessCategory.upsert({
        where: { name: catName },
        update: {},
        create: { name: catName },
      });

      const typesInCategory = businessTypes.filter(
        (b) => b.category === catName,
      );
      for (const type of typesInCategory) {
        const catProfile =
          categoryProfiles[catName] || categoryProfiles['Outros'];
        const override = typeOverrides[type.value] || {};
        const profile = { ...catProfile, ...override };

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
    console.log('✅ Seed de categorias e tipos de negócio finalizado!');

    console.log('🌱 Seeding perguntas sugeridas de FAQ por tipo de negócio...');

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

    const faqSuggestionTemplatesByCategory: Record<
      string,
      FaqSuggestionSeed[]
    > = {
      Saúde: [
        {
          category: 'PAYMENT_METHODS',
          question: 'Quais formas de pagamento vocês aceitam?',
        },
        {
          category: 'INSURANCE',
          question: 'Vocês atendem convênio ou plano de saúde?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Como funciona a primeira consulta?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Preciso levar exames ou documentos no atendimento?',
        },
        {
          category: 'DISCOUNTS',
          question: 'Vocês têm desconto para retorno ou pacote de sessões?',
        },
        {
          category: 'GENERAL',
          question: 'Qual é o horário de funcionamento?',
        },
        {
          category: 'GENERAL',
          question: 'Onde fica a clínica e tem estacionamento?',
        },
      ],
      Beleza: [
        {
          category: 'PAYMENT_METHODS',
          question: 'Quais formas de pagamento vocês aceitam?',
        },
        {
          category: 'DISCOUNTS',
          question: 'Vocês têm desconto para combo de serviços?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Como funciona a avaliação antes do procedimento?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Quais cuidados devo ter antes e depois do procedimento?',
        },
        {
          category: 'GENERAL',
          question: 'Vocês atendem com hora marcada ou por ordem de chegada?',
        },
        {
          category: 'GENERAL',
          question: 'Qual horário de funcionamento do salão?',
        },
        {
          category: 'GENERAL',
          question: 'Onde vocês estão localizados?',
        },
      ],
      Fitness: [
        {
          category: 'PAYMENT_METHODS',
          question: 'Quais formas de pagamento vocês aceitam?',
        },
        {
          category: 'DISCOUNTS',
          question: 'Tem plano mensal ou pacote com desconto?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Como funciona a avaliação física inicial?',
        },
        {
          category: 'WORK_METHOD',
          question: 'As aulas são individuais ou em grupo?',
        },
        {
          category: 'GENERAL',
          question: 'Quais horários de treino vocês têm?',
        },
        {
          category: 'GENERAL',
          question: 'Posso fazer aula experimental?',
        },
        {
          category: 'GENERAL',
          question: 'Qual o endereço do estúdio?',
        },
      ],
      Educação: [
        {
          category: 'PAYMENT_METHODS',
          question: 'Quais formas de pagamento vocês aceitam?',
        },
        {
          category: 'DISCOUNTS',
          question: 'Vocês têm desconto para mensalidade ou aulas em pacote?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Como funciona a aula experimental?',
        },
        {
          category: 'WORK_METHOD',
          question: 'As aulas são online, presenciais ou híbridas?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Como vocês avaliam o nível do aluno?',
        },
        {
          category: 'GENERAL',
          question: 'Quais horários estão disponíveis para aula?',
        },
        {
          category: 'GENERAL',
          question: 'Onde ficam as aulas presenciais?',
        },
      ],
      Consultoria: [
        {
          category: 'PAYMENT_METHODS',
          question: 'Quais formas de pagamento vocês aceitam?',
        },
        {
          category: 'DISCOUNTS',
          question: 'Vocês têm plano recorrente ou pacote com desconto?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Como funciona a primeira reunião de diagnóstico?',
        },
        {
          category: 'WORK_METHOD',
          question: 'O atendimento pode ser online?',
        },
        {
          category: 'GENERAL',
          question: 'Quais documentos preciso enviar antes da reunião?',
        },
        {
          category: 'GENERAL',
          question: 'Qual é o prazo médio para retorno?',
        },
        {
          category: 'GENERAL',
          question: 'Qual o horário de atendimento?',
        },
      ],
      Outros: [
        {
          category: 'PAYMENT_METHODS',
          question: 'Quais formas de pagamento vocês aceitam?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Como funciona o atendimento de vocês?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Como funciona a política de cancelamento e remarcação?',
        },
        {
          category: 'DISCOUNTS',
          question: 'Vocês oferecem desconto para pacote ou fidelidade?',
        },
        {
          category: 'GENERAL',
          question: 'Quais são os horários disponíveis?',
        },
        {
          category: 'GENERAL',
          question: 'Onde vocês atendem?',
        },
      ],
    };

    const faqSuggestionOverridesByTypeValue: Record<
      string,
      FaqSuggestionSeed[]
    > = {
      barbearia: [
        {
          category: 'WORK_METHOD',
          question: 'Vocês fazem corte infantil?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Precisa agendar para barba e cabelo juntos?',
        },
      ],
      odontologia: [
        {
          category: 'INSURANCE',
          question: 'Vocês atendem plano odontológico?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Como funciona avaliação e orçamento odontológico?',
        },
      ],
      veterinaria: [
        {
          category: 'WORK_METHOD',
          question: 'Vocês atendem emergência para pets?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Quais vacinas vocês aplicam?',
        },
      ],
      advocacia: [
        {
          category: 'WORK_METHOD',
          question: 'A primeira consulta jurídica é sigilosa?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Quais documentos devo levar para a consulta?',
        },
      ],
      personal: [
        {
          category: 'WORK_METHOD',
          question:
            'O treino é montado conforme meu objetivo e limitações físicas?',
        },
      ],
      estetica: [
        {
          category: 'WORK_METHOD',
          question: 'Vocês fazem avaliação de pele antes do procedimento?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Existe contraindicação para gestantes?',
        },
      ],
      musica: [
        {
          category: 'WORK_METHOD',
          question: 'Vocês atendem iniciantes sem experiência?',
        },
        {
          category: 'WORK_METHOD',
          question: 'Preciso levar instrumento para a aula?',
        },
      ],
      fotografia: [
        {
          category: 'WORK_METHOD',
          question: 'O pacote inclui edição e entrega digital?',
        },
        {
          category: 'GENERAL',
          question: 'Em quanto tempo as fotos ficam prontas?',
        },
      ],
      manutencao: [
        {
          category: 'WORK_METHOD',
          question: 'Vocês fazem visita técnica no local?',
        },
        {
          category: 'GENERAL',
          question: 'Qual é a área de atendimento de vocês?',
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

    console.log('✅ Seed de sugestões de FAQ finalizado!');
    console.log('✨ Seed completo com sucesso!');
  } catch (e) {
    console.error('❌ Erro no seed:', e);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main();
