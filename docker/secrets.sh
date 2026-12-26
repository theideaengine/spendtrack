#!/bin/sh
# Makes the passwords and keys of this installation once and keeps them in a Docker volume.
set -eu
umask 022
cd "${SECRETS_DIR:-/run/spendtrack}"
parser_dir="${PARSER_SECRETS_DIR:-/run/parser}"
app_dir="${APP_SECRETS_DIR:-/run/app}"
db_dir="${DB_SECRETS_DIR:-/run/db}"
migrate_dir="${MIGRATE_SECRETS_DIR:-/run/migrate}"
for name in postgres_password app_db_password jwt_secret parser_token; do
  [ -s "$name" ] || { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$name.tmp" && mv "$name.tmp" "$name"; }
done
give() {
  to="$1"
  shift
  for name in "$@"; do
    cp "$name" "$to/$name.tmp" && mv "$to/$name.tmp" "$to/$name"
  done
}
# The parser reads untrusted PDF files, so it gets a volume of its own that holds only its token.
# The app faces the browser, so its volume has no database superuser password.
# The database and the migration step get the database passwords and nothing else.
# Runs on every start: an installation made before this split keeps its keys and gets the copies.
give "$parser_dir" parser_token
give "$app_dir" app_db_password jwt_secret parser_token
give "$db_dir" postgres_password app_db_password
give "$migrate_dir" postgres_password
