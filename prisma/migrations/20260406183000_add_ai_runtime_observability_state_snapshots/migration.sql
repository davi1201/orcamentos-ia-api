-- DropIndex
DROP INDEX "tenant_users_email_key";

-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "lastDecisionId" TEXT,
ADD COLUMN     "stateVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "schedule_blocks" ALTER COLUMN "startAt" SET DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "endAt" SET DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "ai_turn_events" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "conversationId" TEXT,
    "phone" TEXT NOT NULL,
    "turnId" TEXT NOT NULL,
    "cycle" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'OK',
    "machineType" TEXT,
    "intentBefore" TEXT,
    "intentAfter" TEXT,
    "stageBefore" TEXT,
    "stageAfter" TEXT,
    "inputText" TEXT,
    "finalResponse" TEXT,
    "toolsAvailable" JSONB,
    "toolsCalled" JSONB,
    "guardActions" JSONB,
    "isSuppressed" BOOLEAN NOT NULL DEFAULT false,
    "latencyMs" INTEGER,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_turn_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_state_snapshots" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "conversationId" TEXT,
    "phone" TEXT NOT NULL,
    "turnId" TEXT NOT NULL,
    "stateVersion" INTEGER NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'ai-agent',
    "globalState" JSONB NOT NULL,
    "history" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_state_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_turn_events_tenantId_createdAt_idx" ON "ai_turn_events"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_turn_events_conversationId_idx" ON "ai_turn_events"("conversationId");

-- CreateIndex
CREATE INDEX "ai_turn_events_turnId_idx" ON "ai_turn_events"("turnId");

-- CreateIndex
CREATE INDEX "ai_state_snapshots_tenantId_createdAt_idx" ON "ai_state_snapshots"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_state_snapshots_conversationId_idx" ON "ai_state_snapshots"("conversationId");

-- CreateIndex
CREATE INDEX "ai_state_snapshots_turnId_idx" ON "ai_state_snapshots"("turnId");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_users_tenantId_email_key" ON "tenant_users"("tenantId", "email");

-- AddForeignKey
ALTER TABLE "ai_turn_events" ADD CONSTRAINT "ai_turn_events_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_turn_events" ADD CONSTRAINT "ai_turn_events_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_state_snapshots" ADD CONSTRAINT "ai_state_snapshots_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_state_snapshots" ADD CONSTRAINT "ai_state_snapshots_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

