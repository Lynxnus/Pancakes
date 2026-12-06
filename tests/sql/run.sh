#!/usr/bin/env bash
# Pruebas de la base de datos contra un Postgres local (NO contra Supabase real).
# Usa las variables estándar de psql: PGHOST, PGPORT, PGUSER (superusuario), PGPASSWORD.
#   PGHOST=localhost PGUSER=postgres ./tests/sql/run.sh
# Cada archivo de prueba corre sobre una base recién creada con el stub + todas las migraciones.
set -e
cd "$(dirname "$0")/../.."
DB=pancakes_test
fresh() {
  psql -d postgres -q -c "drop database if exists $DB" -c "create database $DB" >/dev/null
  psql -d $DB -q -v ON_ERROR_STOP=1 -f tests/sql/00_stub_supabase.sql >/dev/null
  for f in supabase/migrations/*.sql; do psql -d $DB -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || { echo "FALLA MIGRACIÓN: $f"; psql -d $DB -v ON_ERROR_STOP=1 -f "$f"; exit 1; }; done
}
for t in tests/sql/[1-9]*.sql; do
  fresh
  echo "== $t"
  psql -d $DB -f "$t" 2>&1 | grep -vE "^$|^SET$|^RESET$|^DO$|^\(1 row\)$|as_user|^-+$|^ *$"
done
psql -d postgres -q -c "drop database if exists $DB"
