require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const p = new PrismaClient({ adapter });

(async () => {
  const tenantId = 'aa6260e4-cc69-4f35-901e-12bb4267862c';
  const serviceId = '45d12641-05ae-4397-a4a4-f20b512e3b5d';

  const service = await p.service.findUnique({
    where: { id: serviceId },
    select: { id: true, name: true, price: true },
  });
  console.log('=== SERVICE ===');
  console.log(JSON.stringify(service, null, 2));

  const packages = await p.servicePackage.findMany({
    where: { tenantId, isActive: true, services: { some: { serviceId } } },
    include: {
      services: {
        include: { service: { select: { name: true, price: true } } },
      },
    },
  });
  console.log('\n=== PACKAGES WITH THIS SERVICE ===');
  console.log(JSON.stringify(packages, null, 2));

  const allPkgs = await p.servicePackage.findMany({
    where: { tenantId, isActive: true },
    select: { id: true, name: true, price: true },
  });
  console.log('\n=== ALL ACTIVE PACKAGES ===');
  console.log(JSON.stringify(allPkgs, null, 2));

  // Check aiConfig
  const aiConfig = await p.aiConfig.findFirst({
    where: { tenantId },
    select: { allowPackages: true, allowSubscriptions: true },
  });
  console.log('\n=== AI CONFIG ===');
  console.log(JSON.stringify(aiConfig, null, 2));

  await p.$disconnect();
})();
