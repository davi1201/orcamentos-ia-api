import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

const DEFAULT_TENANT_ID = '032fc160-93fb-4d43-9d0a-8600b7c9a0ef';

const WORKING_DAYS = [1, 2, 3, 4, 5, 6];

const FAQ_ENTRIES = [
  {
    category: 'WORK_METHOD',
    title: 'Como funciona o atendimento',
    content:
      'Trabalhamos com visita tecnica no local para validar medidas, infraestrutura eletrica e pontos de instalacao antes da execucao final.',
    order: 0,
  },
  {
    category: 'PAYMENT_METHODS',
    title: 'Formas de pagamento aceitas',
    content:
      'Aceitamos Pix, cartao de credito, cartao de debito e dinheiro, conforme combinado no fechamento do atendimento.',
    order: 1,
  },
  {
    category: 'GENERAL',
    title: 'Prazo medio para agendamento',
    content:
      'O prazo depende da agenda e da complexidade do servico, mas normalmente conseguimos encaixe em ate 72 horas uteis.',
    order: 2,
  },
];

async function main() {
  const tenantId = process.argv[2] || DEFAULT_TENANT_ID;
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error('DATABASE_URL nao definido no ambiente atual.');
  }

  const pool = new Pool({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool as any) });

  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, aiName: true, onboardingCompleted: true },
    });

    if (!tenant) {
      throw new Error(`Tenant nao encontrado: ${tenantId}`);
    }

    await prisma.aiConfig.upsert({
      where: { tenantId },
      create: {
        tenantId,
        tone: 'amigavel, consultivo e objetivo',
        collectName: true,
        collectCpf: true,
        collectAddress: true,
        allowPackages: false,
        allowSubscriptions: false,
      },
      update: {
        collectName: true,
        collectCpf: true,
        collectAddress: true,
      },
    });

    let professional = await prisma.professional.findFirst({
      where: {
        tenantId,
        isActive: true,
        deletedAt: null,
      },
      select: { id: true, name: true },
      orderBy: { createdAt: 'asc' },
    });

    if (!professional) {
      professional = await prisma.professional.create({
        data: {
          tenantId,
          name: 'Equipe Tecnica HVAC',
          phone: '5551999999999',
          description:
            'Equipe tecnica responsavel por instalacao, manutencao e limpeza de ar-condicionado.',
          isActive: true,
        },
        select: { id: true, name: true },
      });
    }

    const activeServices = await prisma.service.findMany({
      where: {
        tenantId,
        isActive: true,
        deletedAt: null,
      },
      select: { id: true, name: true },
      orderBy: { createdAt: 'asc' },
    });

    if (activeServices.length === 0) {
      throw new Error(
        `Tenant ${tenantId} nao possui servicos ativos. Configure servicos antes de executar este script.`,
      );
    }

    const existingLinks = await prisma.professionalService.findMany({
      where: { professionalId: professional.id },
      select: { serviceId: true },
    });

    const linkedServiceIds = new Set(
      existingLinks.map((link) => link.serviceId),
    );
    const missingServiceIds = activeServices
      .map((service) => service.id)
      .filter((serviceId) => !linkedServiceIds.has(serviceId));

    if (missingServiceIds.length > 0) {
      await prisma.professionalService.createMany({
        data: missingServiceIds.map((serviceId) => ({
          professionalId: professional!.id,
          serviceId,
        })),
      });
    }

    const openHoursCount = await prisma.businessHour.count({
      where: {
        tenantId,
        professionalId: professional.id,
        isOpen: true,
      },
    });

    if (openHoursCount === 0) {
      await prisma.businessHour.createMany({
        data: WORKING_DAYS.map((dayOfWeek) => ({
          tenantId,
          professionalId: professional!.id,
          dayOfWeek,
          openTime: '08:00',
          closeTime: '18:00',
          breakStartTime: '12:00',
          breakEndTime: '13:00',
          isOpen: true,
        })),
      });
    }

    let faqCreated = 0;
    for (const faq of FAQ_ENTRIES) {
      const existingFaq = await prisma.tenantFaqInfo.findFirst({
        where: {
          tenantId,
          category: faq.category,
          title: faq.title,
        },
        select: { id: true },
      });

      if (!existingFaq) {
        await prisma.tenantFaqInfo.create({
          data: {
            tenantId,
            category: faq.category,
            title: faq.title,
            content: faq.content,
            order: faq.order,
            isActive: true,
          },
        });
        faqCreated += 1;
      }
    }

    const [professionalCount, businessHourCount, faqCount] = await Promise.all([
      prisma.professional.count({
        where: { tenantId, isActive: true, deletedAt: null },
      }),
      prisma.businessHour.count({ where: { tenantId } }),
      prisma.tenantFaqInfo.count({ where: { tenantId, isActive: true } }),
    ]);

    console.log('[setup-hvac-runtime] Tenant:', tenantId);
    console.log('[setup-hvac-runtime] Nome:', tenant.name);
    console.log(
      '[setup-hvac-runtime] Profissional principal:',
      professional.name,
    );
    console.log(
      '[setup-hvac-runtime] Servicos ativos vinculados:',
      activeServices.length,
    );
    console.log(
      '[setup-hvac-runtime] Horarios cadastrados:',
      businessHourCount,
    );
    console.log('[setup-hvac-runtime] FAQ total:', faqCount);
    console.log('[setup-hvac-runtime] FAQ criadas nesta execucao:', faqCreated);
    console.log(
      '[setup-hvac-runtime] Profissionais ativos:',
      professionalCount,
    );
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    '[setup-hvac-runtime] Falha ao configurar runtime do tenant HVAC',
  );
  console.error(error);
  process.exitCode = 1;
});
