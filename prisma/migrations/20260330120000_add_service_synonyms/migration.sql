-- CreateTable
CREATE TABLE "service_synonyms" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "synonym" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_synonyms_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "service_synonyms_tenantId_idx" ON "service_synonyms"("tenantId");

-- CreateIndex
CREATE INDEX "service_synonyms_serviceId_idx" ON "service_synonyms"("serviceId");

-- CreateIndex
CREATE UNIQUE INDEX "service_synonyms_tenantId_serviceId_synonym_key" ON "service_synonyms"("tenantId", "serviceId", "synonym");

-- AddForeignKey
ALTER TABLE "service_synonyms" ADD CONSTRAINT "service_synonyms_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_synonyms" ADD CONSTRAINT "service_synonyms_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;
