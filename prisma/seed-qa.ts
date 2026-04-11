import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import 'dotenv/config';

const IDS = {
  // Tenants
  install: 'qa-00000000-0000-0000-0000-000000000001',
  maintenance: 'qa-00000000-0000-0000-0000-000000000002',
  hygiene: 'qa-00000000-0000-0000-0000-000000000003',
  contract: 'qa-00000000-0000-0000-0000-000000000004',
  infrastructure: 'qa-00000000-0000-0000-0000-000000000005',

  // Professionals
  installTech1: 'qa-prof-0000-0000-0000-000000000001',
  installTech2: 'qa-prof-0000-0000-0000-000000000002',
  maintenanceTech: 'qa-prof-0000-0000-0000-000000000003',
  hygieneTech1: 'qa-prof-0000-0000-0000-000000000004',
  hygieneTech2: 'qa-prof-0000-0000-0000-000000000005',
  contractTech: 'qa-prof-0000-0000-0000-000000000006',
  infraEngineer: 'qa-prof-0000-0000-0000-000000000007',
  infraTech: 'qa-prof-0000-0000-0000-000000000008',

  // Services
  svcInstallSplit: 'qa-svc-0000-0000-0000-000000000001',
  svcInstallMulti: 'qa-svc-0000-0000-0000-000000000002',
  svcDiagnosis: 'qa-svc-0000-0000-0000-000000000003',
  svcPreventive: 'qa-svc-0000-0000-0000-000000000004',
  svcCorrective: 'qa-svc-0000-0000-0000-000000000005',
  svcHygieneComplete: 'qa-svc-0000-0000-0000-000000000006',
  svcPmocInspection: 'qa-svc-0000-0000-0000-000000000007',
  svcMonthlyContract: 'qa-svc-0000-0000-0000-000000000008',
  svcEmergencyVisit: 'qa-svc-0000-0000-0000-000000000009',
  svcInfraSurvey: 'qa-svc-0000-0000-0000-000000000010',
  svcInfraExecution: 'qa-svc-0000-0000-0000-000000000011',
  svcVrfInstall: 'qa-svc-0000-0000-0000-000000000012',

  // AiConfigs
  aiConfigInstall: 'qa-aic-0000-0000-0000-000000000001',
  aiConfigMaintenance: 'qa-aic-0000-0000-0000-000000000002',
  aiConfigHygiene: 'qa-aic-0000-0000-0000-000000000003',
  aiConfigContract: 'qa-aic-0000-0000-0000-000000000004',
  aiConfigInfrastructure: 'qa-aic-0000-0000-0000-000000000005',

  // ServiceCategories
  catHygiene: 'qa-cat-0000-0000-0000-000000000001',
  catPmoc: 'qa-cat-0000-0000-0000-000000000002',

  // ServicePackage
  pkgContract: 'qa-pkg-0000-0000-0000-000000000001',

  // AiQuestions
  questionInfra1: 'qa-q-00000000-0000-0000-000000000001',
  questionInfra2: 'qa-q-00000000-0000-0000-000000000002',
} as const;

function buildBusinessHours(
  tenantId: string,
  options?: {
    openTime?: string;
    closeTime?: string;
    days?: number[];
    professionalId?: string;
  },
) {
  const openTime = options?.openTime ?? '08:00';
  const closeTime = options?.closeTime ?? '18:00';
  const days = options?.days ?? [1, 2, 3, 4, 5, 6];
  return days.map((dayOfWeek) => ({
    tenantId,
    professionalId: options?.professionalId ?? null,
    dayOfWeek,
    openTime,
    closeTime,
    isOpen: true,
  }));
}

async function ensureBusinessHours(
  prisma: PrismaClient,
  tenantId: string,
  data: ReturnType<typeof buildBusinessHours>,
) {
  const existing = await prisma.businessHour.findFirst({
    where: { tenantId },
  });

  if (!existing) {
    await prisma.businessHour.createMany({ data });
  }
}

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const adapter = new PrismaPg(pool as any);
  const prisma = new PrismaClient({ adapter });

  console.log('🧪 Seeding QA tenants para climatizacao...');

  try {
    const btInstall = await prisma.businessType.findUnique({
      where: { name: 'Instalacao de Ar-Condicionado' },
    });
    const btMaintenance = await prisma.businessType.findUnique({
      where: { name: 'Manutencao de Ar-Condicionado' },
    });
    const btHygiene = await prisma.businessType.findUnique({
      where: { name: 'Limpeza e Higienizacao de Ar-Condicionado' },
    });
    const btContract = await prisma.businessType.findUnique({
      where: { name: 'Contrato Recorrente de Manutencao' },
    });
    const btInfrastructure = await prisma.businessType.findUnique({
      where: { name: 'Infraestrutura para Climatizacao' },
    });

    if (
      !btInstall ||
      !btMaintenance ||
      !btHygiene ||
      !btContract ||
      !btInfrastructure
    ) {
      console.error(
        '❌ BusinessTypes de climatizacao nao encontrados. Rode primeiro: npx prisma db seed',
      );
      console.error({
        install: !!btInstall,
        maintenance: !!btMaintenance,
        hygiene: !!btHygiene,
        contract: !!btContract,
        infrastructure: !!btInfrastructure,
      });
      process.exit(1);
    }

    // 1) INSTALACAO
    console.log('  ❄️ Criando tenant de instalacao...');

    await prisma.tenant.upsert({
      where: { id: IDS.install },
      update: { businessTypeId: btInstall.id },
      create: {
        id: IDS.install,
        name: 'FrioCerto Instalacoes QA',
        slug: 'qa-friocerto-instalacoes',
        aiName: 'Nina',
        businessTypeId: btInstall.id,
        onboardingCompleted: true,
        whatsappPhoneNumber: '5511900000001',
        address: 'Rua do Compressor, 100',
        city: 'Sao Paulo',
        state: 'SP',
        newClientPolicy: 'OPEN',
      },
    });

    await prisma.aiConfig.upsert({
      where: { tenantId: IDS.install },
      update: {},
      create: {
        id: IDS.aiConfigInstall,
        tenantId: IDS.install,
        tone: 'consultivo e objetivo',
        collectName: true,
        collectCpf: false,
        collectEmail: false,
        salesStrategy: 'DIRECT',
        allowPackages: false,
        requireEntryLevel: false,
        askIfFirstTime: false,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.installTech1 },
      update: {},
      create: {
        id: IDS.installTech1,
        tenantId: IDS.install,
        name: 'Rafael Souza',
        phone: '5511900010001',
        sex: 'M',
        description: 'Tecnico instalador de split e multi-split',
        isActive: true,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.installTech2 },
      update: {},
      create: {
        id: IDS.installTech2,
        tenantId: IDS.install,
        name: 'Camila Rocha',
        phone: '5511900010002',
        sex: 'F',
        description: 'Tecnica especialista em instalacao residencial',
        isActive: true,
      },
    });

    const installServices = [
      {
        id: IDS.svcInstallSplit,
        name: 'Instalacao Split ate 18.000 BTUs',
        durationMin: 180,
        price: 850,
      },
      {
        id: IDS.svcInstallMulti,
        name: 'Instalacao Multi-Split',
        durationMin: 300,
        price: 1650,
      },
    ];

    for (const service of installServices) {
      await prisma.service.upsert({
        where: { id: service.id },
        update: {},
        create: {
          id: service.id,
          tenantId: IDS.install,
          name: service.name,
          durationMin: service.durationMin,
          price: service.price,
          isActive: true,
          isEntryLevel: true,
        },
      });

      for (const professionalId of [IDS.installTech1, IDS.installTech2]) {
        await prisma.professionalService.upsert({
          where: {
            professionalId_serviceId: {
              professionalId,
              serviceId: service.id,
            },
          },
          update: {},
          create: { professionalId, serviceId: service.id },
        });
      }
    }

    await ensureBusinessHours(
      prisma,
      IDS.install,
      buildBusinessHours(IDS.install, {
        openTime: '08:00',
        closeTime: '18:00',
      }),
    );

    // 2) MANUTENCAO
    console.log('  🔧 Criando tenant de manutencao...');

    await prisma.tenant.upsert({
      where: { id: IDS.maintenance },
      update: { businessTypeId: btMaintenance.id },
      create: {
        id: IDS.maintenance,
        name: 'Zero Grau Manutencao QA',
        slug: 'qa-zero-grau-manutencao',
        aiName: 'Lia',
        businessTypeId: btMaintenance.id,
        onboardingCompleted: true,
        whatsappPhoneNumber: '5511900000002',
        address: 'Av. Tecnica, 500',
        city: 'Sao Paulo',
        state: 'SP',
        newClientPolicy: 'EVALUATION_REQUIRED',
      },
    });

    await prisma.aiConfig.upsert({
      where: { tenantId: IDS.maintenance },
      update: {},
      create: {
        id: IDS.aiConfigMaintenance,
        tenantId: IDS.maintenance,
        tone: 'tecnico e empatico',
        collectName: true,
        collectCpf: false,
        collectEmail: false,
        salesStrategy: 'CONSULTATIVE',
        allowPackages: false,
        requireEntryLevel: true,
        askIfFirstTime: true,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.maintenanceTech },
      update: {},
      create: {
        id: IDS.maintenanceTech,
        tenantId: IDS.maintenance,
        name: 'Bruno Lima',
        phone: '5511900020001',
        sex: 'M',
        description: 'Tecnico em manutencao preventiva e corretiva',
        isActive: true,
      },
    });

    const maintenanceServices = [
      {
        id: IDS.svcDiagnosis,
        name: 'Avaliacao Tecnica Inicial',
        durationMin: 60,
        price: 180,
        isEntryLevel: true,
      },
      {
        id: IDS.svcPreventive,
        name: 'Manutencao Preventiva',
        durationMin: 90,
        price: 260,
        isEntryLevel: false,
      },
      {
        id: IDS.svcCorrective,
        name: 'Manutencao Corretiva',
        durationMin: 120,
        price: 380,
        isEntryLevel: false,
      },
    ];

    for (const service of maintenanceServices) {
      await prisma.service.upsert({
        where: { id: service.id },
        update: {},
        create: {
          id: service.id,
          tenantId: IDS.maintenance,
          name: service.name,
          durationMin: service.durationMin,
          price: service.price,
          isActive: true,
          isEntryLevel: service.isEntryLevel,
        },
      });

      await prisma.professionalService.upsert({
        where: {
          professionalId_serviceId: {
            professionalId: IDS.maintenanceTech,
            serviceId: service.id,
          },
        },
        update: {},
        create: {
          professionalId: IDS.maintenanceTech,
          serviceId: service.id,
        },
      });
    }

    await ensureBusinessHours(
      prisma,
      IDS.maintenance,
      buildBusinessHours(IDS.maintenance, {
        openTime: '08:00',
        closeTime: '18:00',
      }),
    );

    // 3) HIGIENIZACAO / PMOC
    console.log('  🧼 Criando tenant de higienizacao...');

    await prisma.tenant.upsert({
      where: { id: IDS.hygiene },
      update: { businessTypeId: btHygiene.id },
      create: {
        id: IDS.hygiene,
        name: 'Ar Limpo Higienizacao QA',
        slug: 'qa-ar-limpo-higienizacao',
        aiName: 'Bia',
        businessTypeId: btHygiene.id,
        onboardingCompleted: true,
        whatsappPhoneNumber: '5511900000003',
        address: 'Rua da Ventilacao, 200',
        city: 'Sao Paulo',
        state: 'SP',
        newClientPolicy: 'OPEN',
      },
    });

    await prisma.aiConfig.upsert({
      where: { tenantId: IDS.hygiene },
      update: {},
      create: {
        id: IDS.aiConfigHygiene,
        tenantId: IDS.hygiene,
        tone: 'amigavel e tecnico',
        collectName: true,
        collectCpf: false,
        collectEmail: false,
        salesStrategy: 'CONSULTATIVE',
        allowPackages: false,
        requireEntryLevel: false,
        askIfFirstTime: false,
      },
    });

    await prisma.serviceCategory.upsert({
      where: { tenantId_name: { tenantId: IDS.hygiene, name: 'Higienizacao' } },
      update: {},
      create: {
        id: IDS.catHygiene,
        tenantId: IDS.hygiene,
        name: 'Higienizacao',
        order: 1,
      },
    });

    await prisma.serviceCategory.upsert({
      where: { tenantId_name: { tenantId: IDS.hygiene, name: 'PMOC' } },
      update: {},
      create: {
        id: IDS.catPmoc,
        tenantId: IDS.hygiene,
        name: 'PMOC',
        order: 2,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.hygieneTech1 },
      update: {},
      create: {
        id: IDS.hygieneTech1,
        tenantId: IDS.hygiene,
        name: 'Patricia Melo',
        phone: '5511900030001',
        sex: 'F',
        description: 'Tecnica em higienizacao de sistemas split',
        isActive: true,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.hygieneTech2 },
      update: {},
      create: {
        id: IDS.hygieneTech2,
        tenantId: IDS.hygiene,
        name: 'Diego Prado',
        phone: '5511900030002',
        sex: 'M',
        description: 'Tecnico PMOC e relatorios tecnicos',
        isActive: true,
      },
    });

    const hygieneServices = [
      {
        id: IDS.svcHygieneComplete,
        name: 'Higienizacao Completa de Split',
        durationMin: 90,
        price: 220,
        categoryId: IDS.catHygiene,
      },
      {
        id: IDS.svcPmocInspection,
        name: 'Inspecao PMOC e Relatorio',
        durationMin: 120,
        price: 350,
        categoryId: IDS.catPmoc,
      },
    ];

    for (const service of hygieneServices) {
      await prisma.service.upsert({
        where: { id: service.id },
        update: {
          categories: {
            deleteMany: {},
            create: [{ categoryId: service.categoryId }],
          },
        },
        create: {
          id: service.id,
          tenantId: IDS.hygiene,
          name: service.name,
          durationMin: service.durationMin,
          price: service.price,
          isActive: true,
          isEntryLevel: true,
          categories: {
            create: [{ categoryId: service.categoryId }],
          },
        },
      });
    }

    for (const link of [
      { professionalId: IDS.hygieneTech1, serviceId: IDS.svcHygieneComplete },
      { professionalId: IDS.hygieneTech1, serviceId: IDS.svcPmocInspection },
      { professionalId: IDS.hygieneTech2, serviceId: IDS.svcHygieneComplete },
      { professionalId: IDS.hygieneTech2, serviceId: IDS.svcPmocInspection },
    ]) {
      await prisma.professionalService.upsert({
        where: {
          professionalId_serviceId: {
            professionalId: link.professionalId,
            serviceId: link.serviceId,
          },
        },
        update: {},
        create: {
          professionalId: link.professionalId,
          serviceId: link.serviceId,
        },
      });
    }

    await ensureBusinessHours(
      prisma,
      IDS.hygiene,
      buildBusinessHours(IDS.hygiene, {
        openTime: '08:00',
        closeTime: '17:00',
      }),
    );

    // 4) CONTRATO RECORRENTE
    console.log('  📄 Criando tenant de contrato recorrente...');

    await prisma.tenant.upsert({
      where: { id: IDS.contract },
      update: { businessTypeId: btContract.id },
      create: {
        id: IDS.contract,
        name: 'ClimaPro Contratos QA',
        slug: 'qa-climapro-contratos',
        aiName: 'Maya',
        businessTypeId: btContract.id,
        onboardingCompleted: true,
        whatsappPhoneNumber: '5511900000004',
        address: 'Av. Empresarial, 1000',
        city: 'Sao Paulo',
        state: 'SP',
        newClientPolicy: 'OPEN',
      },
    });

    await prisma.aiConfig.upsert({
      where: { tenantId: IDS.contract },
      update: {},
      create: {
        id: IDS.aiConfigContract,
        tenantId: IDS.contract,
        tone: 'profissional e consultivo',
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
      where: { id: IDS.contractTech },
      update: {},
      create: {
        id: IDS.contractTech,
        tenantId: IDS.contract,
        name: 'Andre Costa',
        phone: '5511900040001',
        sex: 'M',
        description: 'Tecnico lider de contratos recorrentes',
        isActive: true,
      },
    });

    for (const service of [
      {
        id: IDS.svcMonthlyContract,
        name: 'Visita Mensal de Manutencao',
        durationMin: 90,
        price: 260,
      },
      {
        id: IDS.svcEmergencyVisit,
        name: 'Atendimento Emergencial',
        durationMin: 120,
        price: 480,
      },
    ]) {
      await prisma.service.upsert({
        where: { id: service.id },
        update: {},
        create: {
          id: service.id,
          tenantId: IDS.contract,
          name: service.name,
          durationMin: service.durationMin,
          price: service.price,
          isActive: true,
          isEntryLevel: true,
        },
      });

      await prisma.professionalService.upsert({
        where: {
          professionalId_serviceId: {
            professionalId: IDS.contractTech,
            serviceId: service.id,
          },
        },
        update: {},
        create: {
          professionalId: IDS.contractTech,
          serviceId: service.id,
        },
      });
    }

    await prisma.servicePackage.upsert({
      where: { id: IDS.pkgContract },
      update: {},
      create: {
        id: IDS.pkgContract,
        tenantId: IDS.contract,
        name: 'Plano Anual 12 Manutencoes',
        description: 'Plano com 12 visitas preventivas com condicao especial',
        price: 2100,
        isActive: true,
        allowAiSales: true,
      },
    });

    const existingContractItem = await prisma.servicePackageItem.findFirst({
      where: {
        packageId: IDS.pkgContract,
        serviceId: IDS.svcMonthlyContract,
      },
    });

    if (!existingContractItem) {
      await prisma.servicePackageItem.create({
        data: {
          packageId: IDS.pkgContract,
          serviceId: IDS.svcMonthlyContract,
          quantity: 12,
        },
      });
    }

    await ensureBusinessHours(
      prisma,
      IDS.contract,
      buildBusinessHours(IDS.contract, {
        openTime: '07:00',
        closeTime: '19:00',
      }),
    );

    // 5) INFRAESTRUTURA / CORPORATIVO
    console.log('  🏢 Criando tenant de infraestrutura corporativa...');

    await prisma.tenant.upsert({
      where: { id: IDS.infrastructure },
      update: { businessTypeId: btInfrastructure.id },
      create: {
        id: IDS.infrastructure,
        name: 'Engenharia do Frio QA',
        slug: 'qa-engenharia-do-frio',
        aiName: 'Clara',
        businessTypeId: btInfrastructure.id,
        onboardingCompleted: true,
        whatsappPhoneNumber: '5511900000005',
        address: 'Rua das Torres, 300',
        city: 'Sao Paulo',
        state: 'SP',
        newClientPolicy: 'EVALUATION_REQUIRED',
      },
    });

    const infraAiConfig = await prisma.aiConfig.upsert({
      where: { tenantId: IDS.infrastructure },
      update: {},
      create: {
        id: IDS.aiConfigInfrastructure,
        tenantId: IDS.infrastructure,
        tone: 'tecnico, consultivo e formal',
        collectName: true,
        collectCpf: false,
        collectEmail: true,
        salesStrategy: 'CONSULTATIVE',
        allowPackages: false,
        requireEntryLevel: true,
        askIfFirstTime: true,
      },
    });

    await prisma.aiQuestion.upsert({
      where: { id: IDS.questionInfra1 },
      update: {},
      create: {
        id: IDS.questionInfra1,
        aiConfigId: infraAiConfig.id,
        text: 'Qual o tipo do imovel? (Residencial, Comercial, Industrial)',
        type: 'CHOICE',
        options: ['Residencial', 'Comercial', 'Industrial'],
        stage: 'QUALIFYING',
        order: 1,
        isRequired: true,
      },
    });

    await prisma.aiQuestion.upsert({
      where: { id: IDS.questionInfra2 },
      update: {},
      create: {
        id: IDS.questionInfra2,
        aiConfigId: infraAiConfig.id,
        text: 'Quantos ambientes serao climatizados e qual metragem aproximada?',
        type: 'OPEN',
        stage: 'QUALIFYING',
        order: 2,
        isRequired: true,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.infraEngineer },
      update: {},
      create: {
        id: IDS.infraEngineer,
        tenantId: IDS.infrastructure,
        name: 'Eng. Marcelo Paiva',
        phone: '5511900050001',
        sex: 'M',
        description: 'Engenheiro responsavel por projetos de climatizacao',
        isActive: true,
      },
    });

    await prisma.professional.upsert({
      where: { id: IDS.infraTech },
      update: {},
      create: {
        id: IDS.infraTech,
        tenantId: IDS.infrastructure,
        name: 'Fernanda Alves',
        phone: '5511900050002',
        sex: 'F',
        description: 'Tecnica de campo para infraestrutura e comissionamento',
        isActive: true,
      },
    });

    const infraServices = [
      {
        id: IDS.svcInfraSurvey,
        name: 'Visita Tecnica para Infraestrutura',
        durationMin: 120,
        price: 250,
        isEntryLevel: true,
      },
      {
        id: IDS.svcInfraExecution,
        name: 'Execucao de Infraestrutura de Climatizacao',
        durationMin: 360,
        price: 1800,
        isEntryLevel: false,
      },
      {
        id: IDS.svcVrfInstall,
        name: 'Instalacao de Sistema VRF',
        durationMin: 480,
        price: 3500,
        isEntryLevel: false,
      },
    ];

    for (const service of infraServices) {
      await prisma.service.upsert({
        where: { id: service.id },
        update: {},
        create: {
          id: service.id,
          tenantId: IDS.infrastructure,
          name: service.name,
          durationMin: service.durationMin,
          price: service.price,
          isActive: true,
          isEntryLevel: service.isEntryLevel,
        },
      });
    }

    for (const link of [
      { professionalId: IDS.infraEngineer, serviceId: IDS.svcInfraSurvey },
      { professionalId: IDS.infraEngineer, serviceId: IDS.svcVrfInstall },
      { professionalId: IDS.infraTech, serviceId: IDS.svcInfraExecution },
      { professionalId: IDS.infraTech, serviceId: IDS.svcVrfInstall },
    ]) {
      await prisma.professionalService.upsert({
        where: {
          professionalId_serviceId: {
            professionalId: link.professionalId,
            serviceId: link.serviceId,
          },
        },
        update: {},
        create: {
          professionalId: link.professionalId,
          serviceId: link.serviceId,
        },
      });
    }

    await ensureBusinessHours(
      prisma,
      IDS.infrastructure,
      buildBusinessHours(IDS.infrastructure, {
        openTime: '08:00',
        closeTime: '19:00',
        days: [1, 2, 3, 4, 5],
      }),
    );

    console.log('✅ Seed QA finalizado! 5 tenants de climatizacao criados.');
    console.log('   IDs dos tenants:');
    console.log(`   ❄️ Instalacao:     ${IDS.install}`);
    console.log(`   🔧 Manutencao:     ${IDS.maintenance}`);
    console.log(`   🧼 Higienizacao:   ${IDS.hygiene}`);
    console.log(`   📄 Contratos:      ${IDS.contract}`);
    console.log(`   🏢 Infraestrutura: ${IDS.infrastructure}`);
  } catch (error) {
    console.error('❌ Erro no seed QA:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main();
