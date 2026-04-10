-- AlterTable: Add clientPhone to automation_logs
ALTER TABLE "automation_logs" ADD COLUMN "clientPhone" TEXT;

-- CreateTable: tenant_faq_infos
CREATE TABLE "tenant_faq_infos" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_faq_infos_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "tenant_faq_infos" ADD CONSTRAINT "tenant_faq_infos_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
