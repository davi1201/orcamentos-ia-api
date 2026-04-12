terraform {
  required_providers {
    railway = {
      source  = "terraform-community-providers/railway"
      version = "~> 0.6"
    }
  }
}

provider "railway" {
  token = var.railway_token
}

# ─── Variables ──────────────────────────────────────────────────────
variable "railway_token" {
  type      = string
  sensitive = true
}

variable "github_repo" {
  type    = string
  default = "davi1201/agendaia-backend"
}

variable "domain" {
  type    = string
  default = "agendeme.app.br"
}

variable "postgres_user" {
  type    = string
  default = "agendaia"
}

variable "postgres_password" {
  type      = string
  sensitive = true
  default   = "changeme"
}

variable "postgres_db" {
  type    = string
  default = "agendaia"
}

variable "clerk_secret_key" {
  type      = string
  sensitive = true
}
variable "clerk_publishable_key" { type = string }
variable "clerk_webhook_secret" {
  type      = string
  sensitive = true
}
variable "openai_api_key" {
  type      = string
  sensitive = true
}
variable "mastra_api_key" {
  type      = string
  sensitive = true
}
variable "mastra_gateway_url" {
  type    = string
  default = "https://gateway-api.mastra.ai/v1/chat/completions"
}
variable "mastra_model" {
  type    = string
  default = "gemini-2.5-flash"
}
variable "workflow_engine_enabled" {
  type    = string
  default = "true"
}
variable "evolution_api_key" {
  type      = string
  sensitive = true
}
variable "pusher_app_id" { type = string }
variable "pusher_key" { type = string }
variable "pusher_secret" {
  type      = string
  sensitive = true
}
variable "pusher_cluster" {
  type    = string
  default = "us2"
}
variable "asaas_api_key" {
  type      = string
  sensitive = true
}
variable "asaas_api_url" {
  type    = string
  default = "https://sandbox.asaas.com/api/v3"
}
variable "asaas_webhook_token" {
  type      = string
  sensitive = true
}
variable "google_client_id" { type = string }
variable "google_client_secret" {
  type      = string
  sensitive = true
}
variable "google_calendar_api_key" { type = string }
variable "frontend_url" {
  type    = string
  default = "https://app.agendeme.app.br"
}

# ─── Project ────────────────────────────────────────────────────────
resource "railway_project" "staging" {
  name = "agendaia-staging"
}

# ─── Services ───────────────────────────────────────────────────────
resource "railway_service" "postgres" {
  project_id   = railway_project.staging.id
  name         = "Postgres"
  source_image = "postgres:16-alpine"

  volume = {
    mount_path = "/var/lib/postgresql/data"
    name       = "pgdata"
  }
}

resource "railway_service" "redis_app" {
  project_id   = railway_project.staging.id
  name         = "Redis-App"
  source_image = "redis:7-alpine"
}

resource "railway_service" "redis_evolution" {
  project_id   = railway_project.staging.id
  name         = "Redis-Evolution"
  source_image = "redis:7-alpine"
}

resource "railway_service" "evolution" {
  project_id   = railway_project.staging.id
  name         = "Evolution-API"
  source_image = "evoapicloud/evolution-api:v2.3.7"

  volume = {
    mount_path = "/evolution/instances"
    name       = "evo-instances"
  }
}

resource "railway_service" "api" {
  project_id        = railway_project.staging.id
  name              = "API"
  source_repo       = var.github_repo
  source_repo_branch = "main"
}

# ─── Networking ─────────────────────────────────────────────────────
# Gerar subdomínio railway público para a Evolution (necessário para receber webhooks de fora)
resource "railway_service_domain" "evolution" {
  service_id     = railway_service.evolution.id
  environment_id = railway_project.staging.default_environment.id
  subdomain      = "agendaia-evo-staging"
}

# Domínio customizado da API
resource "railway_custom_domain" "api" {
  service_id     = railway_service.api.id
  environment_id = railway_project.staging.default_environment.id
  domain         = "api.${var.domain}"
}

# ─── Variables (collections) ────────────────────────────────────────
resource "railway_variable_collection" "postgres" {
  service_id     = railway_service.postgres.id
  environment_id = railway_project.staging.default_environment.id
  variables = [
    { name = "POSTGRES_USER", value = var.postgres_user },
    { name = "POSTGRES_PASSWORD", value = var.postgres_password },
    { name = "POSTGRES_DB", value = var.postgres_db },
    { name = "PGPORT", value = "5432" },
    { name = "PGDATA", value = "/var/lib/postgresql/data/pgdata" },
  ]
}

resource "railway_variable_collection" "evolution" {
  service_id     = railway_service.evolution.id
  environment_id = railway_project.staging.default_environment.id
  variables = [
    { name = "PORT", value = "8080" },
    { name = "AUTHENTICATION_TYPE", value = "apikey" },
    { name = "AUTHENTICATION_API_KEY", value = var.evolution_api_key },
    { name = "DATABASE_ENABLED", value = "true" },
    { name = "DATABASE_PROVIDER", value = "postgresql" },
    { name = "DATABASE_CONNECTION_URI", value = "postgresql://${var.postgres_user}:${var.postgres_password}@$${{Postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/evolution" },
    { name = "DATABASE_CONNECTION_CLIENT_NAME", value = "evolution" },
    { name = "CACHE_REDIS_ENABLED", value = "true" },
    { name = "CACHE_REDIS_URI", value = "redis://$${{Redis-Evolution.RAILWAY_PRIVATE_DOMAIN}}:6379" },
    { name = "CACHE_REDIS_PREFIX_KEY", value = "evolution" },
    { name = "CACHE_REDIS_SAVE_INSTANCES", value = "false" },
    { name = "CACHE_LOCAL_ENABLED", value = "false" },
    { name = "WEBHOOK_GLOBAL_ENABLED", value = "false" },
    { name = "DEL_INSTANCE", value = "false" },
    { name = "QRCODE_LIMIT", value = "30" },
    { name = "LOG_LEVEL", value = "WARN" },
    { name = "LOG_COLOR", value = "false" },
    { name = "LOG_BAILEYS", value = "error" },
  ]
}

resource "railway_variable_collection" "api" {
  service_id     = railway_service.api.id
  environment_id = railway_project.staging.default_environment.id
  variables = [
    { name = "PORT", value = "3333" },
    { name = "NODE_ENV", value = "production" },
    { name = "DATABASE_URL", value = "postgresql://${var.postgres_user}:${var.postgres_password}@$${{Postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/${var.postgres_db}" },
    { name = "REDIS_URL", value = "redis://$${{Redis-App.RAILWAY_PRIVATE_DOMAIN}}:6379" },
    # Clerk
    { name = "CLERK_SECRET_KEY", value = var.clerk_secret_key },
    { name = "CLERK_PUBLISHABLE_KEY", value = var.clerk_publishable_key },
    { name = "CLERK_WEBHOOK_SECRET", value = var.clerk_webhook_secret },
    # AI
    { name = "OPENAI_API_KEY", value = var.openai_api_key },
    { name = "MASTRA_API_KEY", value = var.mastra_api_key },
    { name = "MASTRA_GATEWAY_URL", value = var.mastra_gateway_url },
    { name = "MASTRA_MODEL", value = var.mastra_model },
    { name = "WORKFLOW_ENGINE_ENABLED", value = var.workflow_engine_enabled },
    # Evolution
    { name = "EVOLUTION_API_URL", value = "http://$${{Evolution-API.RAILWAY_PRIVATE_DOMAIN}}:8080" },
    { name = "EVOLUTION_API_KEY", value = var.evolution_api_key },
    { name = "APP_URL", value = "https://api.${var.domain}/api" },
    # Pusher
    { name = "PUSHER_APP_ID", value = var.pusher_app_id },
    { name = "PUSHER_KEY", value = var.pusher_key },
    { name = "PUSHER_SECRET", value = var.pusher_secret },
    { name = "PUSHER_CLUSTER", value = var.pusher_cluster },
    # Asaas
    { name = "ASAAS_API_KEY", value = var.asaas_api_key },
    { name = "ASAAS_API_URL", value = var.asaas_api_url },
    { name = "ASAAS_WEBHOOK_TOKEN", value = var.asaas_webhook_token },
    # Google Calendar
    { name = "GOOGLE_CLIENT_ID", value = var.google_client_id },
    { name = "GOOGLE_CLIENT_SECRET", value = var.google_client_secret },
    { name = "GOOGLE_REDIRECT_URI", value = "https://api.${var.domain}/api/google-calendar/callback" },
    { name = "GOOGLE_CALENDAR_API_KEY", value = var.google_calendar_api_key },
    # Misc
    { name = "FRONTEND_URL", value = var.frontend_url },
    { name = "REMINDER_CONFIRMATION_MINUTES", value = "1440" },
    { name = "REMINDER_NOTIFICATION_MINUTES", value = "60" },
  ]
}

# ─── Outputs ────────────────────────────────────────────────────────
output "project_id" {
  value = railway_project.staging.id
}

output "api_custom_domain" {
  value = "https://api.${var.domain}"
}

output "api_cname_target" {
  value       = railway_custom_domain.api.dns_record_value
  description = "Aponte CNAME api.agendeme.app.br -> este valor no seu DNS"
}

output "evolution_public_url" {
  value = "https://${railway_service_domain.evolution.domain}"
}

