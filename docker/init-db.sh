#!/bin/sh
# Runs once, on an empty data volume. The app role is a normal role, so row level security applies to it.
set -e
psql -v ON_ERROR_STOP=1 -v pw="$APP_DB_PASSWORD" --username "$POSTGRES_USER" <<'SQL'
create role amcc login password :'pw' nosuperuser nocreatedb nocreaterole nobypassrls;
create database amcc owner amcc;
SQL
