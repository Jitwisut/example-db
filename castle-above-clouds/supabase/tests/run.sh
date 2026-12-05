#!/usr/bin/env bash
# Runs the database security tests on a throwaway Postgres database.
#   PGURL=postgres://postgres@127.0.0.1:5432 ./supabase/tests/run.sh
# The script creates and drops its own database; never point it at a real project.
set -euo pipefail
cd "$(dirname "$0")/.."
PGURL="${PGURL:-postgres://postgres@127.0.0.1:5432}"
DB="cac_security_test_$$"
psql "$PGURL/postgres" -qAtc "create database $DB" >/dev/null
trap 'psql "$PGURL/postgres" -qAtc "drop database if exists $DB" >/dev/null' EXIT
psql "$PGURL/$DB" -q -v ON_ERROR_STOP=1 -f tests/supabase_shim.sql >/dev/null
for f in migrations/*.sql; do
  psql "$PGURL/$DB" -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done
# Unwind the available down migrations, then reapply them before the regression suite.
down=(rollback/*_down.sql)
for ((i=${#down[@]}-1; i>=0; i--)); do
  psql "$PGURL/$DB" -q -v ON_ERROR_STOP=1 -f "${down[i]}" >/dev/null
done
for f in "${down[@]}"; do
  name="${f##*/}"
  psql "$PGURL/$DB" -q -v ON_ERROR_STOP=1 -f "migrations/${name%_down.sql}.sql" >/dev/null
done
psql "$PGURL/$DB" -q -v ON_ERROR_STOP=1 -f tests/castle_repairs.sql
psql "$PGURL/$DB" -q -v ON_ERROR_STOP=1 -f tests/security.test.sql
