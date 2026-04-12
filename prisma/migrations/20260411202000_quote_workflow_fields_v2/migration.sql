-- CreateEnum
CREATE TYPE "QuoteFieldDependencyConditionType" AS ENUM (
  'FIELD_EQUALS',
  'FIELD_NOT_EQUALS',
  'FIELD_FILLED',
  'FIELD_EMPTY'
);

-- CreateEnum
CREATE TYPE "QuoteFieldValueSource" AS ENUM (
  'USER_MESSAGE',
  'TOOL',
  'SYSTEM'
);

-- AlterTable
ALTER TABLE "quote_flow_templates"
ADD COLUMN "entryStepKey" TEXT,
ADD COLUMN "publishedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "quote_conversation_states"
ADD COLUMN "workflowVersion" INTEGER,
ADD COLUMN "pendingFieldKeys" JSONB NOT NULL DEFAULT '[]'::jsonb,
ADD COLUMN "lastAskedFieldKey" TEXT,
ADD COLUMN "extractedContext" JSONB NOT NULL DEFAULT '{}'::jsonb;

-- CreateTable
CREATE TABLE "quote_flow_fields" (
  "id" TEXT NOT NULL,
  "templateId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "answerType" "QuoteAnswerType" NOT NULL DEFAULT 'TEXT',
  "isRequired" BOOLEAN NOT NULL DEFAULT true,
  "order" INTEGER NOT NULL DEFAULT 0,
  "sourceStepKey" TEXT,
  "config" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "quote_flow_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_flow_field_dependencies" (
  "id" TEXT NOT NULL,
  "fieldId" TEXT NOT NULL,
  "dependsOnFieldKey" TEXT NOT NULL,
  "conditionType" "QuoteFieldDependencyConditionType" NOT NULL DEFAULT 'FIELD_FILLED',
  "expectedValue" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "quote_flow_field_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_conversation_field_values" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "conversationStateId" TEXT NOT NULL,
  "fieldId" TEXT,
  "fieldKey" TEXT NOT NULL,
  "rawValue" TEXT,
  "normalizedValue" JSONB,
  "confidence" DECIMAL(5,4),
  "source" "QuoteFieldValueSource" NOT NULL DEFAULT 'USER_MESSAGE',
  "isValid" BOOLEAN NOT NULL DEFAULT true,
  "validationError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "quote_conversation_field_values_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "quote_flow_fields_templateId_key_key" ON "quote_flow_fields"("templateId", "key");

-- CreateIndex
CREATE INDEX "quote_flow_fields_templateId_order_idx" ON "quote_flow_fields"("templateId", "order");

-- CreateIndex
CREATE INDEX "quote_flow_field_dependencies_fieldId_idx" ON "quote_flow_field_dependencies"("fieldId");

-- CreateIndex
CREATE INDEX "quote_flow_field_dependencies_dependsOnFieldKey_idx" ON "quote_flow_field_dependencies"("dependsOnFieldKey");

-- CreateIndex
CREATE UNIQUE INDEX "quote_conversation_field_values_conversationStateId_fieldKey_key" ON "quote_conversation_field_values"("conversationStateId", "fieldKey");

-- CreateIndex
CREATE INDEX "quote_conversation_field_values_tenantId_conversationStateId_idx" ON "quote_conversation_field_values"("tenantId", "conversationStateId");

-- CreateIndex
CREATE INDEX "quote_conversation_field_values_fieldId_idx" ON "quote_conversation_field_values"("fieldId");

-- AddForeignKey
ALTER TABLE "quote_flow_fields" ADD CONSTRAINT "quote_flow_fields_templateId_fkey"
FOREIGN KEY ("templateId") REFERENCES "quote_flow_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_flow_field_dependencies" ADD CONSTRAINT "quote_flow_field_dependencies_fieldId_fkey"
FOREIGN KEY ("fieldId") REFERENCES "quote_flow_fields"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_conversation_field_values" ADD CONSTRAINT "quote_conversation_field_values_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_conversation_field_values" ADD CONSTRAINT "quote_conversation_field_values_conversationStateId_fkey"
FOREIGN KEY ("conversationStateId") REFERENCES "quote_conversation_states"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_conversation_field_values" ADD CONSTRAINT "quote_conversation_field_values_fieldId_fkey"
FOREIGN KEY ("fieldId") REFERENCES "quote_flow_fields"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill
INSERT INTO "quote_flow_fields" (
  "id",
  "templateId",
  "key",
  "label",
  "answerType",
  "isRequired",
  "order",
  "sourceStepKey",
  "config",
  "createdAt",
  "updatedAt"
)
SELECT
  md5(s."id" || '-' || s."templateId" || '-' || s."key"),
  s."templateId",
  s."key",
  s."title",
  s."answerType",
  s."isRequired",
  s."order",
  s."key",
  s."config",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "quote_flow_steps" s;

UPDATE "quote_flow_templates" t
SET "entryStepKey" = src."key"
FROM (
  SELECT DISTINCT ON ("templateId")
    "templateId",
    "key"
  FROM "quote_flow_steps"
  ORDER BY "templateId", "order" ASC
) src
WHERE src."templateId" = t."id"
  AND t."entryStepKey" IS NULL;

UPDATE "quote_flow_templates"
SET "publishedAt" = CURRENT_TIMESTAMP
WHERE "isActive" = true
  AND "publishedAt" IS NULL;

UPDATE "quote_conversation_states"
SET "workflowVersion" = t."version"
FROM "quote_flow_templates" t
WHERE t."id" = "quote_conversation_states"."templateId"
  AND "quote_conversation_states"."workflowVersion" IS NULL;
