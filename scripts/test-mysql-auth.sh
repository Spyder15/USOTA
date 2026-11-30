#!/usr/bin/env bash
set -euo pipefail
env_file=${MYSQL_COMPOSE_ENV_FILE:?Set MYSQL_COMPOSE_ENV_FILE to the local Compose env file}
: "${MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE:?Set MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE to the trusted local public key}"
db="fff_auth_test_$(openssl rand -hex 12)"
transfer_db="fff_auth_test_$(openssl rand -hex 12)"
legacy_db="fff_auth_test_$(openssl rand -hex 12)"
mysql_admin() {
  docker compose --env-file "$env_file" --profile mysql-travel exec -T mysql-travel \
    sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root "$@"' sh "$@"
}
mysql_admin -e "CREATE DATABASE \`$db\`"
transfer_created=false
legacy_created=false
pg_created=false
transfer_pg_created=false
legacy_pg_created=false
cleanup() {
  mysql_admin -e "REVOKE ALL PRIVILEGES ON \`$db\`.* FROM 'fff_travel_dev'@'%'" >/dev/null 2>&1 || true
  mysql_admin -e "DROP DATABASE \`$db\`"
  if [ "$transfer_created" = true ]; then
    mysql_admin -e "REVOKE ALL PRIVILEGES ON \`$transfer_db\`.* FROM 'fff_travel_dev'@'%'" >/dev/null 2>&1 || true
    mysql_admin -e "DROP DATABASE \`$transfer_db\`"
  fi
  if [ "$legacy_created" = true ]; then
    mysql_admin -e "REVOKE ALL PRIVILEGES ON \`$legacy_db\`.* FROM 'fff_travel_dev'@'%'" >/dev/null 2>&1 || true
    mysql_admin -e "DROP DATABASE \`$legacy_db\`"
  fi
  if [ "$pg_created" = true ]; then
    docker compose exec -T postgres dropdb -U usota_dev --if-exists "$db"
  fi
  if [ "$transfer_pg_created" = true ]; then
    docker compose exec -T postgres dropdb -U usota_dev --if-exists "$transfer_db"
  fi
  if [ "$legacy_pg_created" = true ]; then
    docker compose exec -T postgres dropdb -U usota_dev --if-exists "$legacy_db"
  fi
}
trap cleanup EXIT
docker compose exec -T postgres createdb -U usota_dev "$db"
pg_created=true
DATABASE_URL="postgres://usota_dev@127.0.0.1:5432/$db" npm run db:migrate
mysql_admin "$db" < src/db/mysql-auth/0000_auth.sql
mysql_admin -e "GRANT SELECT, INSERT, UPDATE, DELETE ON \`$db\`.* TO 'fff_travel_dev'@'%'"
NODE_OPTIONS=--conditions=react-server npx tsx scripts/test-mysql-auth.ts "$env_file" "$db"
mysql_admin -e "CREATE DATABASE \`$transfer_db\`"
transfer_created=true
docker compose exec -T postgres createdb -U usota_dev "$transfer_db"
transfer_pg_created=true
DATABASE_URL="postgres://usota_dev@127.0.0.1:5432/$transfer_db" npm run db:migrate
mysql_admin "$transfer_db" < src/db/mysql-auth/0000_auth.sql
mysql_admin -e "GRANT SELECT, INSERT, UPDATE, DELETE, ALTER, CREATE ON \`$transfer_db\`.* TO 'fff_travel_dev'@'%'"
NODE_OPTIONS=--conditions=react-server npx tsx scripts/test-mysql-auth-transfer.ts "$env_file" "$transfer_db"
mysql_admin -e "CREATE DATABASE \`$legacy_db\`"
legacy_created=true
docker compose exec -T postgres createdb -U usota_dev "$legacy_db"
legacy_pg_created=true
DATABASE_URL="postgres://usota_dev@127.0.0.1:5432/$legacy_db" npm run db:migrate
mysql_admin "$legacy_db" < src/db/mysql-auth/0000_auth.sql
mysql_admin -e "GRANT SELECT, INSERT, UPDATE, DELETE ON \`$legacy_db\`.* TO 'fff_travel_dev'@'%'"
npx tsx scripts/test-mysql-auth-legacy-transfer.ts "$env_file" "$legacy_db"
