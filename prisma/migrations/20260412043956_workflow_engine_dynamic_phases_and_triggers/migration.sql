-- CreateEnum
CREATE TYPE "WorkflowExecutionMode" AS ENUM ('DETERMINISTIC', 'LLM', 'HYBRID');

-- AlterTable
ALTER TABLE "quote_flow_steps" ADD COLUMN     "executionMode" "WorkflowExecutionMode" NOT NULL DEFAULT 'HYBRID',
ADD COLUMN     "phaseId" TEXT;

-- AlterTable
ALTER TABLE "quote_flow_templates" ADD COLUMN     "description" TEXT,
ADD COLUMN     "entryPhaseKey" TEXT,
ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "triggerIntents" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "triggerKeywords" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "quote_flow_phases" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "purposePrompt" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "allowReturn" BOOLEAN NOT NULL DEFAULT false,
    "availableTools" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "exitConditions" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_flow_phases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "quote_flow_phases_templateId_order_idx" ON "quote_flow_phases"("templateId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "quote_flow_phases_templateId_key_key" ON "quote_flow_phases"("templateId", "key");

-- CreateIndex
CREATE INDEX "quote_flow_steps_phaseId_idx" ON "quote_flow_steps"("phaseId");

-- AddForeignKey
ALTER TABLE "quote_flow_phases" ADD CONSTRAINT "quote_flow_phases_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "quote_flow_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_flow_steps" ADD CONSTRAINT "quote_flow_steps_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "quote_flow_phases"("id") ON DELETE SET NULL ON UPDATE CASCADE;
