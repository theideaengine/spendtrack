#!/bin/sh
# =============================================================================
# SpendTrack (spendtrack): least-privilege application role
# =============================================================================
# The password is read from /run/spendtrack/app_db_password, a file the "secrets"
# container makes once and keeps in a Docker volume. Nothing is hardcoded.
#
# Runs once, when the database volume is first created. The role keeps its password
# afterwards, so an existing volume needs no change.
# =============================================================================
set -e
SPENDTRACK_APP_DB_PASSWORD="${SPENDTRACK_APP_DB_PASSWORD:-$(cat /run/spendtrack/app_db_password)}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'spendtrack_app') THEN
      CREATE ROLE spendtrack_app WITH LOGIN PASSWORD '${SPENDTRACK_APP_DB_PASSWORD}';
    END IF;
  END
  \$\$;

  GRANT CONNECT ON DATABASE ${POSTGRES_DB} TO spendtrack_app;
  GRANT USAGE ON SCHEMA public TO spendtrack_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO spendtrack_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO spendtrack_app;
EOSQL
