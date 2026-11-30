#!/usr/bin/env bash
set -euo pipefail

env_file=${MYSQL_COMPOSE_ENV_FILE:?Set MYSQL_COMPOSE_ENV_FILE to the local Compose env file}
: "${MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE:?Set MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE to the trusted local public key}"
db="fff_hybrid_$(openssl rand -hex 16)"
mysql_admin() {
  docker compose --env-file "$env_file" --profile mysql-travel exec -T mysql-travel \
    sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root "$@"' sh "$@"
}
docker compose exec -T postgres createdb -U usota_dev "$db"
cleanup_pg() { docker compose exec -T postgres dropdb -U usota_dev --if-exists "$db"; }
trap cleanup_pg EXIT
mysql_admin -e "CREATE DATABASE \`$db\`"
cleanup() {
  mysql_admin -e "REVOKE ALL PRIVILEGES ON \`$db\`.* FROM 'fff_travel_dev'@'%'" >/dev/null 2>&1 || true
  mysql_admin -e "DROP DATABASE \`$db\`"
  cleanup_pg
}
trap cleanup EXIT
mysql_admin "$db" < src/db/mysql-travel/0000_travel.sql
mysql_admin -e "GRANT ALL ON \`$db\`.* TO 'fff_travel_dev'@'%'"
mysql_admin "$db" -e "CREATE TRIGGER test_import_failure BEFORE INSERT ON travel_audit_logs FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic rollback test'"
export DATABASE_URL="postgres://usota_dev@127.0.0.1:5432/$db"
npm run db:migrate
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U usota_dev -d "$db" <<'SQL'
INSERT INTO "user" (id, name, email, referral_code) VALUES ('synthetic-client', 'Synthetic client', 'test@example.invalid', 'SYNTHETICCODE');
INSERT INTO "user" (id, name, email, referral_code, role) VALUES ('synthetic-staff', 'Synthetic staff', 'staff@example.invalid', 'SYNTHETICSTAFF', 'operations');
INSERT INTO service_requests (id, reference, user_id, service_type, subject, trip_details, created_at, updated_at)
VALUES ('synthetic-request', 'FFF-TEST-1', 'synthetic-client', 'GROUP_TRAVEL', 'Synthetic import request', '{"legs":[]}', '2026-01-01 01:02:03.123456+00', '2026-01-01 01:02:03.654321+00');
UPDATE service_requests SET status='UNDER_REVIEW' WHERE id='synthetic-request';
UPDATE service_requests SET status='IN_PROGRESS', assigned_to_id='synthetic-staff' WHERE id='synthetic-request';
INSERT INTO service_requests (id, reference, user_id, service_type, subject)
SELECT 'synthetic-' || n, 'FFF-TEST-' || n, 'synthetic-client', 'GROUP_TRAVEL', 'Synthetic request'
FROM generate_series(2, 6) n;
UPDATE service_requests SET status='UNDER_REVIEW' WHERE id IN ('synthetic-3', 'synthetic-4', 'synthetic-5');
UPDATE service_requests SET status='AWAITING_CLIENT_INFORMATION' WHERE id='synthetic-4';
UPDATE service_requests SET status='COMPLETED' WHERE id='synthetic-5';
UPDATE service_requests SET status='CANCELLED' WHERE id='synthetic-6';
INSERT INTO service_request_events (id, service_request_id, event_type, actor_user_id, message)
VALUES ('synthetic-event', 'synthetic-request', 'REQUEST_SUBMITTED', 'synthetic-client', 'Synthetic enquiry');
INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, metadata)
VALUES ('synthetic-audit', 'synthetic-missing', 'SYNTHETIC', 'service_request', 'synthetic-request', '{"synthetic":true}');
SQL
node - "$env_file" "$db" <<'NODE'
const { spawnSync } = require("node:child_process");
const mysql = require("mysql2/promise");
const { readFileSync } = require("node:fs");
process.loadEnvFile(process.argv[2]);
const url = new URL("mysql://fff_travel_dev@127.0.0.1:3307/" + process.argv[3]);
url.password = process.env.MYSQL_DEV_PASSWORD;
const env = { ...process.env, TRAVEL_DB_DRIVER: "mysql", TRAVEL_IMPORT_SYNTHETIC: "true", MYSQL_TRAVEL_URL: url.toString() };
const run = (script) => spawnSync("npm", ["run", script], { env, encoding: "utf8" });
(async () => {
  const connection = await mysql.createConnection({ uri: url.toString(), serverPublicKey: readFileSync(env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE), timezone: "Z" });
  try {
    const invalid = spawnSync("npm", ["run", "db:import-synthetic-travel"], { env: { ...env, TRAVEL_IMPORT_SYNTHETIC: "false" }, encoding: "utf8" });
    if (invalid.status === 0 || run("db:import-synthetic-travel").status === 0) throw Error("Invalid configuration or missing identity was accepted");
    const addUser = spawnSync("docker", ["compose", "exec", "-T", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-U", "usota_dev", "-d", process.argv[3], "-c", `INSERT INTO "user" (id, name, email, referral_code) VALUES ('synthetic-missing', 'Synthetic actor', 'actor@example.invalid', 'SYNTHETICACTOR')`], { encoding: "utf8" });
    if (addUser.status !== 0) throw Error("Could not create synthetic actor");
    if (run("db:import-synthetic-travel").status === 0) throw Error("Injected audit write failure was accepted");
    const [empty] = await connection.query("SELECT (SELECT COUNT(*) FROM service_requests) AS requests, (SELECT COUNT(*) FROM service_request_events) AS events, (SELECT COUNT(*) FROM travel_audit_logs) AS audits");
    if (empty[0].requests !== 0 || empty[0].events !== 0 || empty[0].audits !== 0) throw Error("Failed import did not roll back");
    const dropTrigger = spawnSync("docker", ["compose", "--env-file", process.argv[2], "--profile", "mysql-travel", "exec", "-T", "mysql-travel", "sh", "-c", 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root "$@"', "sh", process.argv[3], "-e", "DROP TRIGGER test_import_failure"], { encoding: "utf8" });
    if (dropTrigger.status !== 0) throw Error("Could not remove synthetic failure trigger");
    if (run("db:import-synthetic-travel").status !== 0) throw Error("Synthetic import failed");
    const [rows] = await connection.query("SELECT status, assigned_to_id, JSON_EXTRACT(trip_details, '$.legs') AS legs, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s.%f') AS updated, (SELECT count(*) FROM service_request_events) AS events, (SELECT count(*) FROM travel_audit_logs) AS audits FROM service_requests WHERE id = 'synthetic-request'");
    const row = rows[0];
    if (row.status !== "IN_PROGRESS" || row.assigned_to_id !== "synthetic-staff" || JSON.stringify(row.legs) !== "[]" || row.created !== "2026-01-01 01:02:03.123456" || row.updated !== "2026-01-01 01:02:03.654321" || row.events !== 1 || row.audits !== 1) throw Error("Synthetic import verification failed");
    const [statuses] = await connection.query("SELECT status FROM service_requests ORDER BY status");
    if (statuses.map((r) => r.status).join(",") !== "AWAITING_CLIENT_INFORMATION,CANCELLED,COMPLETED,IN_PROGRESS,SUBMITTED,UNDER_REVIEW") throw Error("Not all statuses were preserved");
    if (run("db:check-hybrid-identities").status !== 0) throw Error("Identity reconciliation failed");
    if (run("db:import-synthetic-travel").status === 0) throw Error("Import must refuse a nonempty target");
    const [after] = await connection.query("SELECT COUNT(*) AS count FROM service_requests");
    if (after[0].count !== 6) throw Error("Failed import changed the target");
    console.log("Synthetic import, all statuses, precision, identity guards, reconciliation and rollback verified.");
  } finally { await connection.end(); }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
NODE
