import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import 'dotenv/config';

// ── UUIDs fixos para idempotência ──────────────────────────────────────────
const IDS = {
  // Tenants
  barbershop: 'qa-00000000-0000-0000-0000-000000000001',
  health: 'qa-00000000-0000-0000-0000-000000000002',
  beauty: 'qa-00000000-0000-0000-0000-000000000003',
  legal: 'qa-00000000-0000-0000-0000-000000000004',
  fitness: 'qa-00000000-0000-0000-0000-000000000005',

  // Professionals
  barber1: 'qa-prof-0000-0000-0000-000000000001',
  barber2: 'qa-prof-0000-0000-0000-000000000002',
  doctor1: 'qa-prof-0000-0000-0000-000000000003',
  beautyProf1: 'qa-prof-0000-0000-0000-000000000004',
  beautyProf2: 'qa-prof-0000-0000-0000-000000000005',
  lawyer1: 'qa-prof-0000-0000-0000-000000000006',
  personal1: 'qa-prof-0000-0000-0000-000000000007',
  personal2: 'qa-prof-0000-0000-0000-000000000008',

  // Services
  svcCorte: 'qa-svc-0000-0000-0000-000000000001',
  svcBarba: 'qa-svc-0000-0000-0000-000000000002',
  svcCorteBarba: 'qa-svc-0000-0000-0000-000000000003',
  svcAvaliacao: 'qa-svc-0000-0000-0000-000000000004',
  svcConsulta: 'qa-svc-0000-0000-0000-000000000005',
  svcRetorno: 'qa-svc-0000-0000-0000-000000000006',
  svcCorteF: 'qa-svc-0000-0000-0000-000000000007',
  svcEscova: 'qa-svc-0000-0000-0000-000000000008',
  svcManicure: 'qa-svc-0000-0000-0000-000000000009',
  svcHidratacao: 'qa-svc-0000-0000-0000-000000000010',
  svcConsultaJur: 'qa-svc-0000-0000-0000-000000000011',
  svcContrato: 'qa-svc-0000-0000-0000-000000000012',
  svcAvalFisica: 'qa-svc-0000-0000-0000-000000000013',
  svcPersonal: 'qa-svc-0000-0000-0000-000000000014',
  svcFuncional: 'qa-svc-0000-0000-0000-000000000015',

  // AiConfigs
  aiConfigBarber: 'qa-aic-0000-0000-0000-000000000001',
  aiConfigHealth: 'qa-aic-0000-0000-0000-000000000002',
  aiConfigBeauty: 'qa-aic-0000-0000-0000-000000000003',
  aiConfigLegal: 'qa-aic-0000-0000-0000-000000000004',
  aiConfigFitness: 'qa-aic-0000-0000-0000-000000000005',

  // ServiceCategories
  catCabelo: 'qa-cat-0000-0000-0000-000000000001',
  catUnhas: 'qa-cat-0000-0000-0000-000000000002',

  // ServicePackage
  pkgFitness: 'qa-pkg-0000-0000-0000-000000000001',

  // AiQuestions
  questionJur1: 'qa-q-00000000-0000-0000-000000000001',
  questionJur2: 'qa-q-00000000-0000-0000-000000000002',
} as const;

// ── Horários padrão (Seg-Sáb 08:00-18:00) ─────────────────────────────────
function buildBusinessHours(tenantId: string, professionalId?: string) {
  return [1, 2, 3, 4, 5, 6].map((day) => ({
    tenantId,
    professionalId: professionalId ?? null,
    dayOfWeek: day,
    openTime: '08:00',
    closeTime: '18:00',
    isOpen: true,
  }));
}

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const adapter = new PrismaPg(pool as any);
  const prisma = new PrismaClient({ adapter });

  console.log('🧪 Seeding QA test tenants (5 tipos de negócio)...');

  try {
    // ── Buscar BusinessTypes (criados pelo seed principal) ──────────────
    const btBarbearia = await prisma.businessType.findUnique({
      where: { name: 'Barbearia' },
    });
    const btClinica = await prisma.businessType.findUnique({
      where: { name: 'Clínica Médica' },
    });
    const btSalao = await prisma.businessType.findUnique({
      where: { name: 'Salão de Beleza' },
    });
    const btAdvocacia = await prisma.businessType.findUnique({
      where: { name: 'Advocacia' },
    });
    const btPersonal = await prisma.businessType.findUnique({
      where: { name: 'Personal Trainer' },
    });

    if (!btBarbearia || !btClinica || !btSalao || !btAdvocacia || !btPersonal) {
      console.error(
        '❌ BusinessTypes não encontrados. Rode o seed principal primeiro: npx prisma db seed',
      );
      console.error({
        barbearia: !!btBarbearia,
        clinica: !!btClinica,
        salao: !!btSalao,
        advocacia: !!btAdvocacia,
        personal: !!btPersonal,
      });
      process.exit(1);
    }

    // ════════════════════════════════════════════════════════════════════
    // 1. BARBEARIA — Tom descontraído, 2 barbeiros, 3 serviços
    // ════════════════════════════════════════════════════════════════════
    console.log('  🪒 Criando tenant Barbearia...');

    await prisma.tenant.upsert({
      where: { id: IDS.barbershop },
      update: { businessTypeId: btBarbearia.id },
      create: {
        id: IDS.barbershop,
        name: 'Barbearia do Zé QA',
        slug: 'qa-barbearia-ze',
        aiName: 'Zé',
        businessTypeId: btBarbearia.id,
        onboardingCompleted: true,
        whatsappPhoneNumber: '5511900000001',
        address: 'Rua dos Barbeiros, 100',
        city: 'São Paulo',
        state: 'SP',
        newClientPolicy: 'OPEN',
      },
    });

    await prisma.aiConfig.upsert({
      where: { tenantId: IDS.barbershop },
      update: {},
      create: {
        id: IDS.aiConfigBarber,
        tenantId: IDS.barbershop,
        tone: 'descontraído e direto',
        collectName: true,
        collectCpf: false,
        collectEmail: false,
        salesStrategy: 'DIRECT',
        allowPackages: false,
        requireEntryLevel: false,
        askIfFirstTime: false,
      },
    });

    // Professionals
    await prisma.professional.upsert({
      where: { id: IDS.barber1 },
      update: {},
      create: {
        id: IDS.barber1,
        tenantId: IDS.barbershop,
        name: 'Carlos',
        phone: '5511900010001',
        sex: 'M',
        description: 'Especialista em degradê e barba',
        isActive: true,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.barber2 },
      update: {},
      create: {
        id: IDS.barber2,
        tenantId: IDS.barbershop,
        name: 'Rafael',
        phone: '5511900010002',
        sex: 'M',
        description: 'Cortes modernos e coloração',
        isActive: true,
      },
    });

    // Services
    const barberServices = [
      { id: IDS.svcCorte, name: 'Corte de Cabelo', durationMin: 30, price: 45 },
      { id: IDS.svcBarba, name: 'Barba', durationMin: 20, price: 30 },
      {
        id: IDS.svcCorteBarba,
        name: 'Corte + Barba',
        durationMin: 50,
        price: 65,
      },
    ];

    for (const svc of barberServices) {
      await prisma.service.upsert({
        where: { id: svc.id },
        update: {},
        create: {
          id: svc.id,
          tenantId: IDS.barbershop,
          name: svc.name,
          durationMin: svc.durationMin,
          price: svc.price,
          isActive: true,
          isEntryLevel: true,
        },
      });

      // Link both barbers to all services
      for (const profId of [IDS.barber1, IDS.barber2]) {
        await prisma.professionalService.upsert({
          where: {
            professionalId_serviceId: {
              professionalId: profId,
              serviceId: svc.id,
            },
          },
          update: {},
          create: { professionalId: profId, serviceId: svc.id },
        });
      }
    }

    // Business Hours (tenant-level)
    const existingBhBarber = await prisma.businessHour.findFirst({
      where: { tenantId: IDS.barbershop },
    });
    if (!existingBhBarber) {
      await prisma.businessHour.createMany({
        data: buildBusinessHours(IDS.barbershop),
      });
    }

    // ════════════════════════════════════════════════════════════════════
    // 2. CLÍNICA MÉDICA — Avaliação obrigatória, coleta CPF, 1 médico
    // ════════════════════════════════════════════════════════════════════
    console.log('  🏥 Criando tenant Clínica...');

    await prisma.tenant.upsert({
      where: { id: IDS.health },
      update: { businessTypeId: btClinica.id },
      create: {
        id: IDS.health,
        name: 'Clínica Saúde Total QA',
        slug: 'qa-clinica-saude',
        aiName: 'Ana',
        businessTypeId: btClinica.id,
        onboardingCompleted: true,
        whatsappPhoneNumber: '5511900000002',
        address: 'Av. da Saúde, 500',
        city: 'São Paulo',
        state: 'SP',
        newClientPolicy: 'EVALUATION_REQUIRED',
      },
    });

    await prisma.aiConfig.upsert({
      where: { tenantId: IDS.health },
      update: {},
      create: {
        id: IDS.aiConfigHealth,
        tenantId: IDS.health,
        tone: 'educativo e empático',
        collectName: true,
        collectCpf: true,
        collectEmail: false,
        salesStrategy: 'CONSULTATIVE',
        allowPackages: false,
        requireEntryLevel: true,
        askIfFirstTime: true,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.doctor1 },
      update: {},
      create: {
        id: IDS.doctor1,
        tenantId: IDS.health,
        name: 'Dr. Marcos Silva',
        phone: '5511900020001',
        sex: 'M',
        description: 'Clínico geral com 15 anos de experiência',
        isActive: true,
      },
    });

    const healthServices = [
      {
        id: IDS.svcAvaliacao,
        name: 'Avaliação Inicial',
        durationMin: 45,
        price: 150,
        isEntryLevel: true,
      },
      {
        id: IDS.svcConsulta,
        name: 'Consulta de Acompanhamento',
        durationMin: 30,
        price: 200,
        isEntryLevel: false,
      },
      {
        id: IDS.svcRetorno,
        name: 'Retorno',
        durationMin: 20,
        price: 0,
        isEntryLevel: false,
      },
    ];

    for (const svc of healthServices) {
      await prisma.service.upsert({
        where: { id: svc.id },
        update: {},
        create: {
          id: svc.id,
          tenantId: IDS.health,
          name: svc.name,
          durationMin: svc.durationMin,
          price: svc.price,
          isActive: true,
          isEntryLevel: svc.isEntryLevel,
        },
      });

      await prisma.professionalService.upsert({
        where: {
          professionalId_serviceId: {
            professionalId: IDS.doctor1,
            serviceId: svc.id,
          },
        },
        update: {},
        create: { professionalId: IDS.doctor1, serviceId: svc.id },
      });
    }

    const existingBhHealth = await prisma.businessHour.findFirst({
      where: { tenantId: IDS.health },
    });
    if (!existingBhHealth) {
      await prisma.businessHour.createMany({
        data: buildBusinessHours(IDS.health),
      });
    }

    // ════════════════════════════════════════════════════════════════════
    // 3. SALÃO DE BELEZA — 2 categorias, 2 profissionais (F), 4 serviços
    // ════════════════════════════════════════════════════════════════════
    console.log('  💇 Criando tenant Salão...');

    await prisma.tenant.upsert({
      where: { id: IDS.beauty },
      update: { businessTypeId: btSalao.id },
      create: {
        id: IDS.beauty,
        name: 'Studio Bella QA',
        slug: 'qa-studio-bella',
        aiName: 'Bella',
        businessTypeId: btSalao.id,
        onboardingCompleted: true,
        whatsappPhoneNumber: '5511900000003',
        address: 'Rua da Beleza, 200',
        city: 'São Paulo',
        state: 'SP',
        newClientPolicy: 'OPEN',
      },
    });

    await prisma.aiConfig.upsert({
      where: { tenantId: IDS.beauty },
      update: {},
      create: {
        id: IDS.aiConfigBeauty,
        tenantId: IDS.beauty,
        tone: 'descontraído e simpático',
        collectName: true,
        collectCpf: false,
        collectEmail: false,
        salesStrategy: 'CONSULTATIVE',
        allowPackages: true,
        requireEntryLevel: false,
        askIfFirstTime: false,
      },
    });

    // Service Categories
    await prisma.serviceCategory.upsert({
      where: { tenantId_name: { tenantId: IDS.beauty, name: 'Cabelo' } },
      update: {},
      create: {
        id: IDS.catCabelo,
        tenantId: IDS.beauty,
        name: 'Cabelo',
        order: 1,
      },
    });

    await prisma.serviceCategory.upsert({
      where: { tenantId_name: { tenantId: IDS.beauty, name: 'Unhas' } },
      update: {},
      create: {
        id: IDS.catUnhas,
        tenantId: IDS.beauty,
        name: 'Unhas',
        order: 2,
      },
    });

    // Professionals
    await prisma.professional.upsert({
      where: { id: IDS.beautyProf1 },
      update: {},
      create: {
        id: IDS.beautyProf1,
        tenantId: IDS.beauty,
        name: 'Juliana',
        phone: '5511900030001',
        sex: 'F',
        description: 'Cabeleireira e colorista',
        isActive: true,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.beautyProf2 },
      update: {},
      create: {
        id: IDS.beautyProf2,
        tenantId: IDS.beauty,
        name: 'Patrícia',
        phone: '5511900030002',
        sex: 'F',
        description: 'Manicure e pedicure',
        isActive: true,
      },
    });

    const beautyServices = [
      {
        id: IDS.svcCorteF,
        name: 'Corte Feminino',
        durationMin: 45,
        price: 80,
        catId: IDS.catCabelo,
      },
      {
        id: IDS.svcEscova,
        name: 'Escova Progressiva',
        durationMin: 120,
        price: 250,
        catId: IDS.catCabelo,
      },
      {
        id: IDS.svcManicure,
        name: 'Manicure',
        durationMin: 40,
        price: 40,
        catId: IDS.catUnhas,
      },
      {
        id: IDS.svcHidratacao,
        name: 'Hidratação Capilar',
        durationMin: 60,
        price: 120,
        catId: IDS.catCabelo,
      },
    ];

    for (const svc of beautyServices) {
      await prisma.service.upsert({
        where: { id: svc.id },
        update: {
          categories: {
            deleteMany: {},
            create: [{ categoryId: svc.catId }],
          },
        },
        create: {
          id: svc.id,
          tenantId: IDS.beauty,
          name: svc.name,
          durationMin: svc.durationMin,
          price: svc.price,
          isActive: true,
          isEntryLevel: true,
          categories: {
            create: [{ categoryId: svc.catId }],
          },
        },
      });
    }

    // Juliana → Cabelo services | Patrícia → Unhas + Hidratação
    const beautyLinks = [
      { profId: IDS.beautyProf1, svcId: IDS.svcCorteF },
      { profId: IDS.beautyProf1, svcId: IDS.svcEscova },
      { profId: IDS.beautyProf1, svcId: IDS.svcHidratacao },
      { profId: IDS.beautyProf2, svcId: IDS.svcManicure },
      { profId: IDS.beautyProf2, svcId: IDS.svcHidratacao },
    ];

    for (const link of beautyLinks) {
      await prisma.professionalService.upsert({
        where: {
          professionalId_serviceId: {
            professionalId: link.profId,
            serviceId: link.svcId,
          },
        },
        update: {},
        create: { professionalId: link.profId, serviceId: link.svcId },
      });
    }

    const existingBhBeauty = await prisma.businessHour.findFirst({
      where: { tenantId: IDS.beauty },
    });
    if (!existingBhBeauty) {
      await prisma.businessHour.createMany({
        data: buildBusinessHours(IDS.beauty),
      });
    }

    // ════════════════════════════════════════════════════════════════════
    // 4. ADVOCACIA — Tom formal, perguntas de qualificação, 1 advogado
    // ════════════════════════════════════════════════════════════════════
    console.log('  ⚖️  Criando tenant Advocacia...');

    await prisma.tenant.upsert({
      where: { id: IDS.legal },
      update: { businessTypeId: btAdvocacia.id },
      create: {
        id: IDS.legal,
        name: 'Escritório Souza & Associados QA',
        slug: 'qa-advocacia-souza',
        aiName: 'Clara',
        businessTypeId: btAdvocacia.id,
        onboardingCompleted: true,
        whatsappPhoneNumber: '5511900000004',
        address: 'Av. Paulista, 1000, sala 501',
        city: 'São Paulo',
        state: 'SP',
        newClientPolicy: 'OPEN',
      },
    });

    const legalAiConfig = await prisma.aiConfig.upsert({
      where: { tenantId: IDS.legal },
      update: {},
      create: {
        id: IDS.aiConfigLegal,
        tenantId: IDS.legal,
        tone: 'formal e profissional',
        collectName: true,
        collectCpf: true,
        collectEmail: true,
        salesStrategy: 'CONSULTATIVE',
        allowPackages: false,
        requireEntryLevel: false,
        askIfFirstTime: true,
      },
    });

    // Perguntas de qualificação
    await prisma.aiQuestion.upsert({
      where: { id: IDS.questionJur1 },
      update: {},
      create: {
        id: IDS.questionJur1,
        aiConfigId: legalAiConfig.id,
        text: 'Qual a área do direito que precisa de auxílio? (Família, Trabalhista, Criminal, Cível, Outro)',
        type: 'CHOICE',
        options: ['Família', 'Trabalhista', 'Criminal', 'Cível', 'Outro'],
        stage: 'QUALIFYING',
        order: 1,
        isRequired: true,
      },
    });

    await prisma.aiQuestion.upsert({
      where: { id: IDS.questionJur2 },
      update: {},
      create: {
        id: IDS.questionJur2,
        aiConfigId: legalAiConfig.id,
        text: 'Pode descrever brevemente o seu caso?',
        type: 'OPEN',
        stage: 'QUALIFYING',
        order: 2,
        isRequired: true,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.lawyer1 },
      update: {},
      create: {
        id: IDS.lawyer1,
        tenantId: IDS.legal,
        name: 'Dr. Henrique Souza',
        phone: '5511900040001',
        sex: 'M',
        description: 'Advogado generalista, OAB/SP 123456',
        isActive: true,
      },
    });

    const legalServices = [
      {
        id: IDS.svcConsultaJur,
        name: 'Consulta Jurídica',
        durationMin: 60,
        price: 300,
      },
      {
        id: IDS.svcContrato,
        name: 'Elaboração de Contrato',
        durationMin: 90,
        price: 500,
      },
    ];

    for (const svc of legalServices) {
      await prisma.service.upsert({
        where: { id: svc.id },
        update: {},
        create: {
          id: svc.id,
          tenantId: IDS.legal,
          name: svc.name,
          durationMin: svc.durationMin,
          price: svc.price,
          isActive: true,
          isEntryLevel: true,
        },
      });

      await prisma.professionalService.upsert({
        where: {
          professionalId_serviceId: {
            professionalId: IDS.lawyer1,
            serviceId: svc.id,
          },
        },
        update: {},
        create: { professionalId: IDS.lawyer1, serviceId: svc.id },
      });
    }

    const existingBhLegal = await prisma.businessHour.findFirst({
      where: { tenantId: IDS.legal },
    });
    if (!existingBhLegal) {
      // Escritório: Seg-Sex 09:00-18:00
      await prisma.businessHour.createMany({
        data: [1, 2, 3, 4, 5].map((day) => ({
          tenantId: IDS.legal,
          dayOfWeek: day,
          openTime: '09:00',
          closeTime: '18:00',
          isOpen: true,
        })),
      });
    }

    // ════════════════════════════════════════════════════════════════════
    // 5. PERSONAL TRAINER — Pacotes AI, coleta email, 2 profissionais
    // ════════════════════════════════════════════════════════════════════
    console.log('  🏋️ Criando tenant Fitness...');

    await prisma.tenant.upsert({
      where: { id: IDS.fitness },
      update: { businessTypeId: btPersonal.id },
      create: {
        id: IDS.fitness,
        name: 'Studio Fit QA',
        slug: 'qa-studio-fit',
        aiName: 'Léo',
        businessTypeId: btPersonal.id,
        onboardingCompleted: true,
        whatsappPhoneNumber: '5511900000005',
        address: 'Rua do Esporte, 300',
        city: 'São Paulo',
        state: 'SP',
        newClientPolicy: 'OPEN',
      },
    });

    await prisma.aiConfig.upsert({
      where: { tenantId: IDS.fitness },
      update: {},
      create: {
        id: IDS.aiConfigFitness,
        tenantId: IDS.fitness,
        tone: 'energético e motivador',
        collectName: true,
        collectCpf: false,
        collectEmail: true,
        salesStrategy: 'ANCHORING',
        allowPackages: true,
        requireEntryLevel: false,
        askIfFirstTime: false,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.personal1 },
      update: {},
      create: {
        id: IDS.personal1,
        tenantId: IDS.fitness,
        name: 'Leonardo',
        phone: '5511900050001',
        sex: 'M',
        description: 'CREF 012345-G/SP, especialista em hipertrofia',
        isActive: true,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.personal2 },
      update: {},
      create: {
        id: IDS.personal2,
        tenantId: IDS.fitness,
        name: 'Fernanda',
        phone: '5511900050002',
        sex: 'F',
        description: 'CREF 067890-G/SP, especialista em funcional',
        isActive: true,
      },
    });

    const fitnessServices = [
      {
        id: IDS.svcAvalFisica,
        name: 'Avaliação Física',
        durationMin: 60,
        price: 120,
      },
      {
        id: IDS.svcPersonal,
        name: 'Sessão de Personal',
        durationMin: 60,
        price: 100,
      },
      {
        id: IDS.svcFuncional,
        name: 'Treino Funcional',
        durationMin: 45,
        price: 80,
      },
    ];

    for (const svc of fitnessServices) {
      await prisma.service.upsert({
        where: { id: svc.id },
        update: {},
        create: {
          id: svc.id,
          tenantId: IDS.fitness,
          name: svc.name,
          durationMin: svc.durationMin,
          price: svc.price,
          isActive: true,
          isEntryLevel: true,
        },
      });

      // Both personals offer all services
      for (const profId of [IDS.personal1, IDS.personal2]) {
        await prisma.professionalService.upsert({
          where: {
            professionalId_serviceId: {
              professionalId: profId,
              serviceId: svc.id,
            },
          },
          update: {},
          create: { professionalId: profId, serviceId: svc.id },
        });
      }
    }

    // Service Package (allowAiSales = true)
    await prisma.servicePackage.upsert({
      where: { id: IDS.pkgFitness },
      update: {},
      create: {
        id: IDS.pkgFitness,
        tenantId: IDS.fitness,
        name: 'Pacote 10 Sessões',
        description: '10 sessões de personal com desconto',
        price: 800,
        isActive: true,
        allowAiSales: true,
      },
    });

    // Package items: 10x Personal session
    const existingPkgItem = await prisma.servicePackageItem.findFirst({
      where: { packageId: IDS.pkgFitness, serviceId: IDS.svcPersonal },
    });
    if (!existingPkgItem) {
      await prisma.servicePackageItem.create({
        data: {
          packageId: IDS.pkgFitness,
          serviceId: IDS.svcPersonal,
          quantity: 10,
        },
      });
    }

    const existingBhFitness = await prisma.businessHour.findFirst({
      where: { tenantId: IDS.fitness },
    });
    if (!existingBhFitness) {
      // Seg-Sáb 06:00-21:00 (academia abre cedo)
      await prisma.businessHour.createMany({
        data: [1, 2, 3, 4, 5, 6].map((day) => ({
          tenantId: IDS.fitness,
          dayOfWeek: day,
          openTime: '06:00',
          closeTime: '21:00',
          isOpen: true,
        })),
      });
    }

    // ════════════════════════════════════════════════════════════════════
    console.log('✅ Seed QA finalizado! 5 tenants criados.');
    console.log('   IDs dos tenants:');
    console.log(`   🪒 Barbearia:  ${IDS.barbershop}`);
    console.log(`   🏥 Clínica:    ${IDS.health}`);
    console.log(`   💇 Salão:      ${IDS.beauty}`);
    console.log(`   ⚖️  Advocacia:  ${IDS.legal}`);
    console.log(`   🏋️ Fitness:    ${IDS.fitness}`);
  } catch (e) {
    console.error('❌ Erro no seed QA:', e);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main();
