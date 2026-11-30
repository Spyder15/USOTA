#!/usr/bin/env bash
set -euo pipefail
env_file=${MYSQL_COMPOSE_ENV_FILE:?Set MYSQL_COMPOSE_ENV_FILE to the local Compose env file}
: "${MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE:?Set MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE to the trusted local public key}"
db="fff_ledger_test_$(openssl rand -hex 12)"
mysql_admin() {
  docker compose --env-file "$env_file" --profile mysql-travel exec -T mysql-travel \
    sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root "$@"' sh "$@"
}
mysql_admin -e "CREATE DATABASE \`$db\`"
pg_created=false
cleanup() {
  for table in synthetic_amounts synthetic_ledger_accounts synthetic_ledger_transactions synthetic_ledger_postings synthetic_ledger_audit snapshot_ledger_accounts snapshot_ledger_transactions snapshot_ledger_postings; do
    mysql_admin -e "REVOKE ALL PRIVILEGES ON \`$db\`.\`$table\` FROM 'fff_travel_dev'@'%'" >/dev/null 2>&1 || true
  done
  mysql_admin -e "REVOKE EXECUTE ON PROCEDURE \`$db\`.synthetic_post_adjustment FROM 'fff_travel_dev'@'%'" >/dev/null 2>&1 || true
  mysql_admin -e "DROP DATABASE \`$db\`"
  if [ "$pg_created" = true ]; then
    docker compose exec -T postgres dropdb -U usota_dev --if-exists "$db"
  fi
}
trap cleanup EXIT
docker compose exec -T postgres createdb -U usota_dev "$db"
pg_created=true
DATABASE_URL="postgres://usota_dev@127.0.0.1:5432/$db" npm run db:migrate
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U usota_dev -d "$db" -c \
  'CREATE TABLE synthetic_amounts (id integer PRIMARY KEY, amount numeric(78,0) NOT NULL CHECK (amount > 0))'
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U usota_dev -d "$db" <<'SQL'
BEGIN;
INSERT INTO ledger_accounts (id, code, label, account_type, asset_code, token_decimals, network, token_contract, created_at) VALUES
  ('snapshot-debit', 'snapshot-debit', 'Synthetic debit', 'ASSET', 'SYNTHETIC', 6, 'SYNTHETIC', 'TOKEN', '2026-01-01 01:02:03.123456+00'),
  ('snapshot-credit', 'snapshot-credit', 'Synthetic credit', 'LIABILITY', 'SYNTHETIC', 6, 'SYNTHETIC', 'TOKEN', '2026-01-01 01:02:03.654321+00');
INSERT INTO ledger_transactions (id, event_type, idempotency_key, source_type, source_id, reason, created_by, verified_by, verified_at, created_at)
VALUES ('snapshot-transaction', 'MANUAL_ADJUSTMENT', 'snapshot-key', 'manual_adjustment', 'snapshot-source', 'Synthetic adjustment', 'synthetic-actor', 'synthetic-actor', '2026-01-02 01:02:03.123456+00', '2026-01-02 01:02:03.654321+00');
INSERT INTO ledger_postings (id, transaction_id, account_id, direction, amount_base_units, asset_code, token_decimals, network, token_contract, created_at) VALUES
  ('snapshot-posting-1', 'snapshot-transaction', 'snapshot-debit', 'DEBIT', repeat('9', 78)::numeric, 'SYNTHETIC', 6, 'SYNTHETIC', 'TOKEN', '2026-01-03 01:02:03.123456+00'),
  ('snapshot-posting-2', 'snapshot-transaction', 'snapshot-credit', 'CREDIT', repeat('9', 78)::numeric, 'SYNTHETIC', 6, 'SYNTHETIC', 'TOKEN', '2026-01-03 01:02:03.654321+00');
COMMIT;
SQL
mysql_admin "$db" <<'SQL'
CREATE TABLE synthetic_amounts (
  id int PRIMARY KEY,
  high_part decimal(39,0) unsigned NOT NULL,
  low_part decimal(39,0) unsigned NOT NULL,
  CHECK (high_part > 0 OR low_part > 0)
);
SQL
mysql_admin "$db" < src/db/mysql-ledger/0000_manual_adjustment_experiment.sql
mysql_admin "$db" < src/db/mysql-ledger/0001_snapshot_experiment.sql
mysql_admin "$db" <<'SQL'
INSERT INTO synthetic_ledger_accounts (id, asset_code, token_decimals, network, token_contract) VALUES
  ('debit', 'SYNTHETIC', 6, 'SYNTHETIC', 'TOKEN'),
  ('credit', 'SYNTHETIC', 6, 'SYNTHETIC', 'TOKEN'),
  ('wrong-token', 'SYNTHETIC', 6, 'SYNTHETIC', 'OTHER');
SQL
mysql_admin -e "GRANT SELECT, INSERT ON \`$db\`.synthetic_amounts TO 'fff_travel_dev'@'%'"
for table in synthetic_ledger_accounts synthetic_ledger_transactions synthetic_ledger_postings synthetic_ledger_audit; do
  mysql_admin -e "GRANT SELECT ON \`$db\`.\`$table\` TO 'fff_travel_dev'@'%'"
done
for table in snapshot_ledger_accounts snapshot_ledger_transactions snapshot_ledger_postings; do
  mysql_admin -e "GRANT SELECT, INSERT ON \`$db\`.\`$table\` TO 'fff_travel_dev'@'%'"
done
mysql_admin -e "GRANT EXECUTE ON PROCEDURE \`$db\`.synthetic_post_adjustment TO 'fff_travel_dev'@'%'"
npx tsx scripts/test-mysql-ledger.ts "$env_file" "$db"
mysql_admin "$db" -e "CREATE TRIGGER snapshot_injected_failure BEFORE INSERT ON snapshot_ledger_postings FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic rollback test'"
npx tsx scripts/test-mysql-ledger-transfer.ts "$env_file" "$db" failure
mysql_admin "$db" -e "DROP TRIGGER snapshot_injected_failure"
npx tsx scripts/test-mysql-ledger-transfer.ts "$env_file" "$db" success
if mysql_admin "$db" -e "UPDATE synthetic_ledger_postings SET amount_low=2 WHERE transaction_id='synthetic-transaction'" >/dev/null 2>&1; then
  echo "Synthetic ledger immutability guard failed." >&2
  exit 1
fi
mysql_admin "$db" -e "CREATE TRIGGER synthetic_audit_failure BEFORE INSERT ON synthetic_ledger_audit FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic rollback test'"
if mysql_admin "$db" -e "CALL synthetic_post_adjustment('rollback', 'rollback-key', 'Synthetic adjustment', 'debit', 'credit', 0, 1)" >/dev/null 2>&1; then
  echo "Synthetic ledger failure injection failed." >&2
  exit 1
fi
state=$(mysql_admin -N -B "$db" -e "SELECT (SELECT COUNT(*) FROM synthetic_ledger_transactions), (SELECT COUNT(*) FROM synthetic_ledger_postings), (SELECT COUNT(*) FROM synthetic_ledger_audit)")
if [ "$state" != $'2\t4\t2' ]; then
  echo "Synthetic ledger partial write was not rolled back." >&2
  exit 1
fi
echo "Synthetic immutable history and injected-failure rollback verified."
