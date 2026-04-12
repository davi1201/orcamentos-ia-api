import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

async function main() {
  const tenantId = process.argv[2];
  const confirmed = process.argv.includes('--confirm');

  if (!tenantId) {
    throw new Error(
      'Informe o tenantId. Exemplo: npm run tenant:reset:workspace -- <tenantId> --confirm',
    );
  }

  if (!confirmed) {
    throw new Error('Reset bloqueado. Adicione --confirm para executar.');
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL nao definido.');
  }

  const pool = new Pool({ connectionString });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool as any) });

  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, slug: true },
    });

    if (!tenant) {
      throw new Error(`Tenant nao encontrado: ${tenantId}`);
    }

    await prisma.tenant.update({
      where: { id: tenantId },
      data: { businessTypeId: null },
    });

    const tableRows = await prisma.$queryRawUnsafe<
      Array<{ table_name: string }>
    >(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
      ORDER BY table_name ASC
    `);

    const protectedTables = new Set([
      '_prisma_migrations',
      'tenants',
      'tenant_users',
      'business_types',
    ]);

    const truncatableTables = tableRows
      .map((row) => row.table_name)
      .filter((tableName) => !protectedTables.has(tableName));

    if (truncatableTables.length > 0) {
      const truncateSql = `TRUNCATE TABLE ${truncatableTables
        .map((tableName) => `"${tableName.replace(/"/g, '""')}"`)
        .join(', ')} RESTART IDENTITY CASCADE`;

      await prisma.$executeRawUnsafe(truncateSql);
    }

    await prisma.tenantUser.deleteMany({
      where: {
        tenantId: { not: tenantId },
      },
    });

    await prisma.tenant.deleteMany({
      where: {
        id: { not: tenantId },
      },
    });

    console.log(
      JSON.stringify(
        {
          success: true,
          tenantKept: tenant,
          keptTables: ['tenants', 'tenant_users'],
          truncatedTablesCount: truncatableTables.length,
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('[reset-workspace-keep-tenant] Falha ao resetar workspace');
  console.error(error);
  process.exitCode = 1;
});
