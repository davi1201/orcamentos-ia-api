-- ============================================================
-- Migration: add all missing tables and columns
-- ============================================================

-- ── Missing ENUM types ──────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "BillingCycle" AS ENUM ('MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "SubscriptionStatus" AS ENUM ('PENDING', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommissionModel" AS ENUM ('FIXED_PERCENT', 'PER_SERVICE', 'HYBRID');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommissionSource" AS ENUM ('APPOINTMENT', 'PACKAGE', 'SUBSCRIPTION');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommissionStatus" AS ENUM ('PENDING', 'APPROVED', 'PAID');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── Missing columns: tenants ────────────────────────────────
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "fallbackPhone" TEXT;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "evolutionInstanceName" TEXT;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "asaasAccountId" TEXT;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "asaasWalletId" TEXT;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "asaasApiKey" TEXT;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "asaasAccountStatus" TEXT DEFAULT 'PENDING';

-- ── Missing columns: schedule_blocks ────────────────────────
ALTER TABLE "schedule_blocks" ADD COLUMN IF NOT EXISTS "isRecurring" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "schedule_blocks" ADD COLUMN IF NOT EXISTS "dayOfWeek" INTEGER;
ALTER TABLE "schedule_blocks" ADD COLUMN IF NOT EXISTS "startTime" TEXT;
ALTER TABLE "schedule_blocks" ADD COLUMN IF NOT EXISTS "endTime" TEXT;

-- ── New table: ai_usage_logs ────────────────────────────────
CREATE TABLE IF NOT EXISTS "ai_usage_logs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "conversationId" TEXT,
    "model" TEXT NOT NULL,
    "promptTokens" INTEGER NOT NULL DEFAULT 0,
    "completionTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheWriteTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheReadTokens" INTEGER NOT NULL DEFAULT 0,
    "totalTokens" INTEGER NOT NULL DEFAULT 0,
    "estimatedCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "stage" TEXT,
    "machineType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ai_usage_logs_tenantId_createdAt_idx" ON "ai_usage_logs"("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "ai_usage_logs_tenantId_idx" ON "ai_usage_logs"("tenantId");

ALTER TABLE "ai_usage_logs" DROP CONSTRAINT IF EXISTS "ai_usage_logs_tenantId_fkey";
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── New table: tenant_ai_usage ──────────────────────────────
CREATE TABLE IF NOT EXISTS "tenant_ai_usage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "totalTokens" INTEGER NOT NULL DEFAULT 0,
    "totalCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "tokenLimit" INTEGER,
    "limitReachedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_ai_usage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "tenant_ai_usage_tenantId_periodStart_key" ON "tenant_ai_usage"("tenantId", "periodStart");
CREATE INDEX IF NOT EXISTS "tenant_ai_usage_tenantId_idx" ON "tenant_ai_usage"("tenantId");

ALTER TABLE "tenant_ai_usage" DROP CONSTRAINT IF EXISTS "tenant_ai_usage_tenantId_fkey";
ALTER TABLE "tenant_ai_usage" ADD CONSTRAINT "tenant_ai_usage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── New table: subscription_plans ───────────────────────────
CREATE TABLE IF NOT EXISTS "subscription_plans" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "billingCycle" "BillingCycle" NOT NULL DEFAULT 'MONTHLY',
    "isUnlimited" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "subscription_plans" DROP CONSTRAINT IF EXISTS "subscription_plans_tenantId_fkey";
ALTER TABLE "subscription_plans" ADD CONSTRAINT "subscription_plans_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── New table: subscription_plan_items ──────────────────────
CREATE TABLE IF NOT EXISTS "subscription_plan_items" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "sessionsPerMonth" INTEGER,

    CONSTRAINT "subscription_plan_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "subscription_plan_items_planId_serviceId_key" ON "subscription_plan_items"("planId", "serviceId");

ALTER TABLE "subscription_plan_items" DROP CONSTRAINT IF EXISTS "subscription_plan_items_planId_fkey";
ALTER TABLE "subscription_plan_items" ADD CONSTRAINT "subscription_plan_items_planId_fkey" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "subscription_plan_items" DROP CONSTRAINT IF EXISTS "subscription_plan_items_serviceId_fkey";
ALTER TABLE "subscription_plan_items" ADD CONSTRAINT "subscription_plan_items_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── New table: client_subscriptions ─────────────────────────
CREATE TABLE IF NOT EXISTS "client_subscriptions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'PENDING',
    "startDate" TIMESTAMP(3) NOT NULL,
    "nextBillingDate" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "asaasSubscriptionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "client_subscriptions_asaasSubscriptionId_key" ON "client_subscriptions"("asaasSubscriptionId");

ALTER TABLE "client_subscriptions" DROP CONSTRAINT IF EXISTS "client_subscriptions_tenantId_fkey";
ALTER TABLE "client_subscriptions" ADD CONSTRAINT "client_subscriptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "client_subscriptions" DROP CONSTRAINT IF EXISTS "client_subscriptions_clientId_fkey";
ALTER TABLE "client_subscriptions" ADD CONSTRAINT "client_subscriptions_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "client_subscriptions" DROP CONSTRAINT IF EXISTS "client_subscriptions_planId_fkey";
ALTER TABLE "client_subscriptions" ADD CONSTRAINT "client_subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── New table: subscription_usages ──────────────────────────
CREATE TABLE IF NOT EXISTS "subscription_usages" (
    "id" TEXT NOT NULL,
    "clientSubscriptionId" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_usages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "subscription_usages_appointmentId_key" ON "subscription_usages"("appointmentId");

ALTER TABLE "subscription_usages" DROP CONSTRAINT IF EXISTS "subscription_usages_clientSubscriptionId_fkey";
ALTER TABLE "subscription_usages" ADD CONSTRAINT "subscription_usages_clientSubscriptionId_fkey" FOREIGN KEY ("clientSubscriptionId") REFERENCES "client_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "subscription_usages" DROP CONSTRAINT IF EXISTS "subscription_usages_appointmentId_fkey";
ALTER TABLE "subscription_usages" ADD CONSTRAINT "subscription_usages_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── New table: subscription_payments ────────────────────────
CREATE TABLE IF NOT EXISTS "subscription_payments" (
    "id" TEXT NOT NULL,
    "clientSubscriptionId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "gatewayId" TEXT,
    "billingPeriodStart" TIMESTAMP(3) NOT NULL,
    "billingPeriodEnd" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_payments_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "subscription_payments" DROP CONSTRAINT IF EXISTS "subscription_payments_clientSubscriptionId_fkey";
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_clientSubscriptionId_fkey" FOREIGN KEY ("clientSubscriptionId") REFERENCES "client_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── New table: commission_configs ────────────────────────────
CREATE TABLE IF NOT EXISTS "commission_configs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "model" "CommissionModel" NOT NULL DEFAULT 'FIXED_PERCENT',
    "defaultPercent" DECIMAL(5,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_configs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "commission_configs_professionalId_key" ON "commission_configs"("professionalId");

ALTER TABLE "commission_configs" DROP CONSTRAINT IF EXISTS "commission_configs_tenantId_fkey";
ALTER TABLE "commission_configs" ADD CONSTRAINT "commission_configs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "commission_configs" DROP CONSTRAINT IF EXISTS "commission_configs_professionalId_fkey";
ALTER TABLE "commission_configs" ADD CONSTRAINT "commission_configs_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "professionals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── New table: commission_service_overrides ──────────────────
CREATE TABLE IF NOT EXISTS "commission_service_overrides" (
    "id" TEXT NOT NULL,
    "commissionConfigId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "percent" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "commission_service_overrides_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "commission_service_overrides_commissionConfigId_serviceId_key" ON "commission_service_overrides"("commissionConfigId", "serviceId");

ALTER TABLE "commission_service_overrides" DROP CONSTRAINT IF EXISTS "commission_service_overrides_commissionConfigId_fkey";
ALTER TABLE "commission_service_overrides" ADD CONSTRAINT "commission_service_overrides_commissionConfigId_fkey" FOREIGN KEY ("commissionConfigId") REFERENCES "commission_configs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "commission_service_overrides" DROP CONSTRAINT IF EXISTS "commission_service_overrides_serviceId_fkey";
ALTER TABLE "commission_service_overrides" ADD CONSTRAINT "commission_service_overrides_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── New table: commission_records ────────────────────────────
CREATE TABLE IF NOT EXISTS "commission_records" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "serviceId" TEXT,
    "source" "CommissionSource" NOT NULL DEFAULT 'APPOINTMENT',
    "grossAmount" DECIMAL(10,2) NOT NULL,
    "commissionPercent" DECIMAL(5,2) NOT NULL,
    "commissionAmount" DECIMAL(10,2) NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commission_records_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "commission_records" DROP CONSTRAINT IF EXISTS "commission_records_tenantId_fkey";
ALTER TABLE "commission_records" ADD CONSTRAINT "commission_records_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "commission_records" DROP CONSTRAINT IF EXISTS "commission_records_professionalId_fkey";
ALTER TABLE "commission_records" ADD CONSTRAINT "commission_records_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "professionals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "commission_records" DROP CONSTRAINT IF EXISTS "commission_records_appointmentId_fkey";
ALTER TABLE "commission_records" ADD CONSTRAINT "commission_records_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "commission_records" DROP CONSTRAINT IF EXISTS "commission_records_serviceId_fkey";
ALTER TABLE "commission_records" ADD CONSTRAINT "commission_records_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;
