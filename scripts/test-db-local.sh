#!/usr/bin/env bash
# Roda migrações + testes pgTAP num Postgres comum (sem Docker), usando o
# shim de scripts/db. Útil onde `supabase test db` não está disponível.
# Requer psql e pg_prove (pacote pgtap). A conexão vem das variáveis padrão
# do libpq (PGHOST, PGPORT, PGUSER, PGPASSWORD) e PGDATABASE deve ser um banco
# vazio, que este script usa como descartável.
set -euo pipefail

: "${PGDATABASE:?Defina PGDATABASE com um banco vazio}"
cd "$(dirname "$0")/.."

psql -v ON_ERROR_STOP=1 -q -f scripts/db/supabase-minimo.sql
for f in supabase/migrations/*.sql; do
  echo "→ $f"
  psql -v ON_ERROR_STOP=1 -q -f "$f"
done
psql -v ON_ERROR_STOP=1 -q -c "create extension if not exists pgtap with schema extensions;"
pg_prove supabase/tests/database/*.test.sql
