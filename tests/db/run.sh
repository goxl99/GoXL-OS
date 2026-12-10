#!/usr/bin/env bash
# Runs migrations + RLS tests against a throwaway database.
# Usage: PGHOST=... PGPORT=... PGUSER=postgres tests/db/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=goxltest
psql -q -c "drop database if exists $DB" -c "create database $DB" 2>/dev/null
for f in tests/db/stubs.sql supabase/migrations/*.sql; do psql -d $DB -v ON_ERROR_STOP=1 -q -f "$f" >/dev/null; done
psql -d $DB -v ON_ERROR_STOP=1 -q -t -A -f tests/db/rls.test.sql | grep -E '\|| checks,' || true
