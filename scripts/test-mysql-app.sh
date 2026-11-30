#!/usr/bin/env bash
set -euo pipefail
env_file=${MYSQL_COMPOSE_ENV_FILE:?Set MYSQL_COMPOSE_ENV_FILE to the local Compose env file}
: "${MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE:?Set MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE to the trusted local public key}"
db="fff_app_test_$(openssl rand -hex 16)"
mysql_admin() {
  docker compose --env-file "$env_file" --profile mysql-travel exec -T mysql-travel \
    sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root "$@"' sh "$@"
}
mysql_admin -e "CREATE DATABASE \`$db\`"
cleanup() {
  mysql_admin -e "REVOKE ALL PRIVILEGES ON \`$db\`.* FROM 'fff_travel_dev'@'%'" >/dev/null 2>&1 || true
  mysql_admin -e "DROP DATABASE \`$db\`"
}
trap cleanup EXIT
mysql_admin "$db" < src/db/mysql-auth/0000_auth.sql
mysql_admin "$db" < src/db/mysql-travel/0000_travel.sql
mysql_admin "$db" < src/db/mysql-travel/0001_identity_fk.sql
mysql_admin -e "GRANT SELECT, INSERT, UPDATE, DELETE ON \`$db\`.* TO 'fff_travel_dev'@'%'"
NODE_OPTIONS=--conditions=react-server npx tsx scripts/test-mysql-app.ts "$env_file" "$db"
