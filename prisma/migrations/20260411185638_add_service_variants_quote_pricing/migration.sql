-- AlterTable
ALTER TABLE "quote_flow_step_options" ADD COLUMN     "serviceVariantId" TEXT;

-- CreateTable
CREATE TABLE "service_variants" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "priceDelta" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_item_variants" (
    "id" TEXT NOT NULL,
    "quoteItemId" TEXT NOT NULL,
    "serviceVariantId" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "priceDelta" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quote_item_variants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "service_variants_tenantId_serviceId_isActive_idx" ON "service_variants"("tenantId", "serviceId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "service_variants_serviceId_code_key" ON "service_variants"("serviceId", "code");

-- CreateIndex
CREATE INDEX "quote_item_variants_quoteItemId_idx" ON "quote_item_variants"("quoteItemId");

-- CreateIndex
CREATE INDEX "quote_item_variants_serviceVariantId_idx" ON "quote_item_variants"("serviceVariantId");

-- CreateIndex
CREATE INDEX "quote_flow_step_options_serviceVariantId_idx" ON "quote_flow_step_options"("serviceVariantId");

-- AddForeignKey
ALTER TABLE "service_variants" ADD CONSTRAINT "service_variants_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_variants" ADD CONSTRAINT "service_variants_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_flow_step_options" ADD CONSTRAINT "quote_flow_step_options_serviceVariantId_fkey" FOREIGN KEY ("serviceVariantId") REFERENCES "service_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_item_variants" ADD CONSTRAINT "quote_item_variants_quoteItemId_fkey" FOREIGN KEY ("quoteItemId") REFERENCES "quote_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_item_variants" ADD CONSTRAINT "quote_item_variants_serviceVariantId_fkey" FOREIGN KEY ("serviceVariantId") REFERENCES "service_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
