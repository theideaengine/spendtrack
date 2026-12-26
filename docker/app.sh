#!/bin/sh
# Reads the keys made by secrets.sh, then starts the app.
set -eu
key() { cat "/run/spendtrack/$1"; }
export JWT_SECRET="${JWT_SECRET:-$(key jwt_secret)}"
export PARSER_TOKEN="${PARSER_TOKEN:-$(key parser_token)}"
export DATABASE_URL="${DATABASE_URL:-postgresql://spendtrack_app:$(key app_db_password)@db:5432/spendtrack}"
exec node server.js
