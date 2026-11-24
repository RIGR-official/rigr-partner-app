#!/usr/bin/env bash
# Runs the database access-rule tests against a throw-away local Postgres (needs psql and a running server).
# Usage: bash tests/db/run.sh   (set PGUSER/PGHOST as usual)
set -e
cd "$(dirname "$0")"
DB=rigr_test
psql -q -c "drop database if exists $DB" -c "create database $DB" postgres
psql -q -d $DB -f 00_stub_supabase.sql
psql -q -d $DB -f ../../supabase/schema.sql 2>&1 | grep -i error && { echo "SCHEMA ERRORS"; exit 1; } || true
for f in 10_owner_isolation.sql 20_more_checks.sql 30_health.sql 40_names.sql 50_edit_attacks.sql; do echo "##### $f"; psql -q -d $DB -f $f 2>&1; done
