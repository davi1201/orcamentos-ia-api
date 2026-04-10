/*
  Warnings:

  - You are about to drop the column `aiAskIfFirstTime` on the `tenants` table. All the data in the column will be lost.
  - You are about to drop the column `aiExplainFirst` on the `tenants` table. All the data in the column will be lost.
  - You are about to drop the column `aiTone` on the `tenants` table. All the data in the column will be lost.
  - You are about to drop the column `aiWelcomeMessage` on the `tenants` table. All the data in the column will be lost.

*/
-- CreateEnum
CREATE TYPE "SalesStrategy" AS ENUM ('CONSULTATIVE', 'DIRECT', 'UPSIDEDOWN');

-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('OPEN', 'CHOICE');

-- AlterTable
ALTER TABLE "tenants" DROP COLUMN "aiAskIfFirstTime",
DROP COLUMN "aiExplainFirst",
DROP COLUMN "aiTone",
DROP COLUMN "aiWelcomeMessage";

-- CreateTable
CREATE TABLE "ai_configs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tone" TEXT NOT NULL DEFAULT 'amigável e profissional',
    "welcomeMessage" TEXT,
    "askIfFirstTime" BOOLEAN NOT NULL DEFAULT false,
    "explainFirst" TEXT,
    "salesStrategy" "SalesStrategy" NOT NULL DEFAULT 'CONSULTATIVE',
    "allowPackages" BOOLEAN NOT NULL DEFAULT true,
    "allowSubscriptions" BOOLEAN NOT NULL DEFAULT false,
    "collectName" BOOLEAN NOT NULL DEFAULT true,
    "collectCpf" BOOLEAN NOT NULL DEFAULT false,
    "collectEmail" BOOLEAN NOT NULL DEFAULT false,
    "collectBirthDate" BOOLEAN NOT NULL DEFAULT false,
    "collectAddress" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_questions" (
    "id" TEXT NOT NULL,
    "aiConfigId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "type" "QuestionType" NOT NULL DEFAULT 'OPEN',
    "options" JSONB,
    "stage" "PipelineState" NOT NULL DEFAULT 'QUALIFYING',
    "order" INTEGER NOT NULL DEFAULT 0,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_answers" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_answers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_configs_tenantId_key" ON "ai_configs"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "client_answers_clientId_questionId_key" ON "client_answers"("clientId", "questionId");

-- AddForeignKey
ALTER TABLE "ai_configs" ADD CONSTRAINT "ai_configs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_questions" ADD CONSTRAINT "ai_questions_aiConfigId_fkey" FOREIGN KEY ("aiConfigId") REFERENCES "ai_configs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_answers" ADD CONSTRAINT "client_answers_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_answers" ADD CONSTRAINT "client_answers_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ai_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
