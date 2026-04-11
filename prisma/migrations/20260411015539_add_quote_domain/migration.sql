-- CreateEnum
CREATE TYPE "QuoteAnswerType" AS ENUM ('TEXT', 'NUMBER', 'CHOICE', 'MULTI_CHOICE', 'BOOLEAN', 'LOCATION', 'MEDIA');

-- CreateEnum
CREATE TYPE "QuoteRuleScope" AS ENUM ('GLOBAL', 'SERVICE', 'REGION');

-- CreateEnum
CREATE TYPE "QuoteRuleType" AS ENUM ('UNIT_PRICE', 'FIXED_FEE', 'MULTIPLIER', 'PERCENT_SURCHARGE', 'PERCENT_DISCOUNT');

-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('IN_PROGRESS', 'NEEDS_REVIEW', 'READY_TO_SEND', 'SENT', 'APPROVED', 'REJECTED', 'EXPIRED', 'CONVERTED_TO_APPOINTMENT');

-- CreateEnum
CREATE TYPE "QuoteApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "QuoteApprovalChannel" AS ENUM ('WHATSAPP', 'DASHBOARD', 'API');

-- CreateEnum
CREATE TYPE "QuoteIntentType" AS ENUM ('BUDGET', 'SCHEDULING', 'QUESTION', 'OUT_OF_SCOPE', 'COMPLAINT', 'PERSONAL');

-- CreateEnum
CREATE TYPE "QuoteConversationStatus" AS ENUM ('IN_PROGRESS', 'WAITING_CUSTOMER', 'WAITING_HUMAN', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "quote_flow_templates" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_flow_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_flow_steps" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answerType" "QuoteAnswerType" NOT NULL DEFAULT 'TEXT',
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "config" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_flow_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_flow_step_options" (
    "id" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "priceDelta" DECIMAL(10,2),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_flow_step_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_price_rules" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "serviceId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" "QuoteRuleScope" NOT NULL DEFAULT 'GLOBAL',
    "ruleType" "QuoteRuleType" NOT NULL,
    "unitPrice" DECIMAL(10,2),
    "fixedAmount" DECIMAL(10,2),
    "minValue" DECIMAL(10,2),
    "maxValue" DECIMAL(10,2),
    "multiplier" DECIMAL(10,4),
    "metadata" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_price_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_drafts" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "conversationId" TEXT,
    "templateId" TEXT,
    "status" "QuoteStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "subtotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "displacementFee" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "discountTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "summary" TEXT,
    "assumptions" JSONB,
    "requiresHumanReview" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "convertedAppointmentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_items" (
    "id" TEXT NOT NULL,
    "quoteDraftId" TEXT NOT NULL,
    "serviceId" TEXT,
    "priceRuleId" TEXT,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(10,2) NOT NULL,
    "lineTotal" DECIMAL(10,2) NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quote_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_approvals" (
    "id" TEXT NOT NULL,
    "quoteDraftId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "channel" "QuoteApprovalChannel" NOT NULL DEFAULT 'WHATSAPP',
    "status" "QuoteApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "approvedBy" TEXT,
    "clientMessage" TEXT,
    "metadata" JSONB,
    "approvedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_attachments" (
    "id" TEXT NOT NULL,
    "quoteDraftId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clientId" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "storageProvider" TEXT,
    "sizeBytes" INTEGER,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quote_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_pdf_documents" (
    "id" TEXT NOT NULL,
    "quoteDraftId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "checksum" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quote_pdf_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_conversation_states" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "templateId" TEXT,
    "quoteDraftId" TEXT,
    "currentStepKey" TEXT,
    "currentStepOrder" INTEGER NOT NULL DEFAULT 0,
    "collectedAnswers" JSONB NOT NULL DEFAULT '{}',
    "lastIntent" "QuoteIntentType" NOT NULL DEFAULT 'BUDGET',
    "status" "QuoteConversationStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_conversation_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "quote_flow_templates_tenantId_isActive_idx" ON "quote_flow_templates"("tenantId", "isActive");

-- CreateIndex
CREATE INDEX "quote_flow_steps_templateId_order_idx" ON "quote_flow_steps"("templateId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "quote_flow_steps_templateId_key_key" ON "quote_flow_steps"("templateId", "key");

-- CreateIndex
CREATE INDEX "quote_flow_step_options_stepId_order_idx" ON "quote_flow_step_options"("stepId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "quote_flow_step_options_stepId_value_key" ON "quote_flow_step_options"("stepId", "value");

-- CreateIndex
CREATE INDEX "quote_price_rules_tenantId_isActive_idx" ON "quote_price_rules"("tenantId", "isActive");

-- CreateIndex
CREATE INDEX "quote_price_rules_serviceId_idx" ON "quote_price_rules"("serviceId");

-- CreateIndex
CREATE UNIQUE INDEX "quote_price_rules_tenantId_code_key" ON "quote_price_rules"("tenantId", "code");

-- CreateIndex
CREATE INDEX "quote_drafts_tenantId_status_idx" ON "quote_drafts"("tenantId", "status");

-- CreateIndex
CREATE INDEX "quote_drafts_clientId_status_idx" ON "quote_drafts"("clientId", "status");

-- CreateIndex
CREATE INDEX "quote_drafts_conversationId_idx" ON "quote_drafts"("conversationId");

-- CreateIndex
CREATE INDEX "quote_items_quoteDraftId_idx" ON "quote_items"("quoteDraftId");

-- CreateIndex
CREATE INDEX "quote_items_serviceId_idx" ON "quote_items"("serviceId");

-- CreateIndex
CREATE INDEX "quote_items_priceRuleId_idx" ON "quote_items"("priceRuleId");

-- CreateIndex
CREATE INDEX "quote_approvals_quoteDraftId_status_idx" ON "quote_approvals"("quoteDraftId", "status");

-- CreateIndex
CREATE INDEX "quote_approvals_tenantId_createdAt_idx" ON "quote_approvals"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "quote_attachments_quoteDraftId_idx" ON "quote_attachments"("quoteDraftId");

-- CreateIndex
CREATE INDEX "quote_attachments_tenantId_uploadedAt_idx" ON "quote_attachments"("tenantId", "uploadedAt");

-- CreateIndex
CREATE INDEX "quote_pdf_documents_quoteDraftId_version_idx" ON "quote_pdf_documents"("quoteDraftId", "version");

-- CreateIndex
CREATE INDEX "quote_pdf_documents_tenantId_generatedAt_idx" ON "quote_pdf_documents"("tenantId", "generatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "quote_conversation_states_conversationId_key" ON "quote_conversation_states"("conversationId");

-- CreateIndex
CREATE INDEX "quote_conversation_states_tenantId_status_idx" ON "quote_conversation_states"("tenantId", "status");

-- CreateIndex
CREATE INDEX "quote_conversation_states_clientId_updatedAt_idx" ON "quote_conversation_states"("clientId", "updatedAt");

-- AddForeignKey
ALTER TABLE "quote_flow_templates" ADD CONSTRAINT "quote_flow_templates_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_flow_steps" ADD CONSTRAINT "quote_flow_steps_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "quote_flow_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_flow_step_options" ADD CONSTRAINT "quote_flow_step_options_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "quote_flow_steps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_price_rules" ADD CONSTRAINT "quote_price_rules_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_price_rules" ADD CONSTRAINT "quote_price_rules_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_drafts" ADD CONSTRAINT "quote_drafts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_drafts" ADD CONSTRAINT "quote_drafts_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_drafts" ADD CONSTRAINT "quote_drafts_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_drafts" ADD CONSTRAINT "quote_drafts_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "quote_flow_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_quoteDraftId_fkey" FOREIGN KEY ("quoteDraftId") REFERENCES "quote_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_priceRuleId_fkey" FOREIGN KEY ("priceRuleId") REFERENCES "quote_price_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_approvals" ADD CONSTRAINT "quote_approvals_quoteDraftId_fkey" FOREIGN KEY ("quoteDraftId") REFERENCES "quote_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_approvals" ADD CONSTRAINT "quote_approvals_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_approvals" ADD CONSTRAINT "quote_approvals_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_attachments" ADD CONSTRAINT "quote_attachments_quoteDraftId_fkey" FOREIGN KEY ("quoteDraftId") REFERENCES "quote_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_attachments" ADD CONSTRAINT "quote_attachments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_attachments" ADD CONSTRAINT "quote_attachments_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_pdf_documents" ADD CONSTRAINT "quote_pdf_documents_quoteDraftId_fkey" FOREIGN KEY ("quoteDraftId") REFERENCES "quote_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_pdf_documents" ADD CONSTRAINT "quote_pdf_documents_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_conversation_states" ADD CONSTRAINT "quote_conversation_states_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_conversation_states" ADD CONSTRAINT "quote_conversation_states_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_conversation_states" ADD CONSTRAINT "quote_conversation_states_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_conversation_states" ADD CONSTRAINT "quote_conversation_states_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "quote_flow_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_conversation_states" ADD CONSTRAINT "quote_conversation_states_quoteDraftId_fkey" FOREIGN KEY ("quoteDraftId") REFERENCES "quote_drafts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
