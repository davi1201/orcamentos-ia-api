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

  console.log('🌱 Seeding test database with HVAC business data...');

  const tenantId = '1d447aae-68c7-47e6-863b-a0fc736ea29a';

  try {
    // Create Tenant
    const tenant = await prisma.tenant.upsert({
      where: { id: tenantId },
      update: {},
      create: {
        id: tenantId,
        name: 'ClimaTest Instalacoes',
        slug: 'climatest-instalacoes',
        onboardingCompleted: true,
      },
    });

    // Create Professional
    const professional = await prisma.professional.create({
      data: {
        tenantId,
        name: 'Tecnico de Teste',
        phone: '5544888888888',
        isActive: true,
      },
    });

    // Create Service
    const service = await prisma.service.create({
      data: {
        tenantId,
        name: 'Instalacao Split 12000 BTUs',
        durationMin: 180,
        price: 850,
        isActive: true,
      },
    });

    // Link Professional to Service
    await prisma.professionalService.create({
      data: {
        professionalId: professional.id,
        serviceId: service.id,
      },
    });

    console.log('✅ Test database HVAC business data seeded!');
  } catch (e) {
    console.error('❌ Erro no seed de teste:', e);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main();
