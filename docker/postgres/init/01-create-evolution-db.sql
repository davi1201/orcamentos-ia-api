-- Cria o banco usado pela Evolution API no mesmo servidor Postgres do projeto.
SELECT 'CREATE DATABASE evolution_orcamentos'
WHERE NOT EXISTS (
  SELECT FROM pg_database WHERE datname = 'evolution_orcamentos'
)\gexec
