-- CreateTable
CREATE TABLE "service_category_services" (
    "categoryId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_category_services_pkey" PRIMARY KEY ("categoryId","serviceId")
);

-- CreateIndex
CREATE INDEX "service_category_services_serviceId_idx" ON "service_category_services"("serviceId");

-- Backfill dados legados da coluna services.categoryId
INSERT INTO "service_category_services" ("categoryId", "serviceId", "createdAt")
SELECT s."categoryId", s."id", NOW()
FROM "services" s
WHERE s."categoryId" IS NOT NULL
ON CONFLICT ("categoryId", "serviceId") DO NOTHING;

-- DropForeignKey
ALTER TABLE "services" DROP CONSTRAINT "services_categoryId_fkey";

-- AlterTable
ALTER TABLE "services" DROP COLUMN "categoryId";

-- AddForeignKey
ALTER TABLE "service_category_services" ADD CONSTRAINT "service_category_services_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "service_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_category_services" ADD CONSTRAINT "service_category_services_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;
