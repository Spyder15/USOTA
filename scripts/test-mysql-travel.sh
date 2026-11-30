#!/usr/bin/env bash
set -euo pipefail

env_file=${MYSQL_COMPOSE_ENV_FILE:?Set MYSQL_COMPOSE_ENV_FILE to the local Compose env file}
db="fff_mysql_test_$(openssl rand -hex 12)"
mysql() {
  docker compose --env-file "$env_file" --profile mysql-travel exec -T mysql-travel \
    sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root "$@"' sh "$@"
}
mysql -e "CREATE DATABASE \`$db\`"
cleanup() {
  mysql -e "DROP DATABASE \`$db\`"
}
trap cleanup EXIT
mysql "$db" < src/db/mysql-travel/0000_travel.sql

expect_failure() {
  if mysql "$db" -e "$1" >/dev/null 2>&1; then
    echo "Expected database guard to reject a write." >&2
    exit 1
  fi
}

mysql "$db" <<'SQL'
INSERT INTO service_requests (id, reference, user_id, service_type, subject)
VALUES ('request-1', 'FFF-TEST-1', 'client-1', 'GROUP_TRAVEL', 'Synthetic travel request');
INSERT INTO service_request_events (id, service_request_id, event_type, actor_user_id, message)
VALUES ('event-1', 'request-1', 'REQUEST_SUBMITTED', 'client-1', 'Synthetic enquiry');
INSERT INTO travel_audit_logs (id, actor_user_id, action, target_type, target_id)
VALUES ('audit-1', 'staff-1', 'TEST', 'service_request', 'request-1');
UPDATE service_requests SET status = 'UNDER_REVIEW' WHERE id = 'request-1';
SQL

expect_failure "INSERT INTO service_requests (id, reference, user_id, service_type, subject, status) VALUES ('bad', 'bad', 'client-1', 'GROUP_TRAVEL', 'Invalid state', 'COMPLETED')"
expect_failure "UPDATE service_requests SET status = 'SUBMITTED' WHERE id = 'request-1'"
expect_failure "UPDATE service_requests SET subject = 'Modified request' WHERE id = 'request-1'"
expect_failure "UPDATE service_request_events SET message = 'Altered' WHERE id = 'event-1'"
expect_failure "DELETE FROM service_request_events WHERE id = 'event-1'"
expect_failure "UPDATE travel_audit_logs SET action = 'ALTERED' WHERE id = 'audit-1'"
expect_failure "DELETE FROM travel_audit_logs WHERE id = 'audit-1'"
expect_failure "INSERT INTO service_request_events (id, service_request_id, event_type, message) VALUES ('missing', 'nonexistent', 'CLIENT_MESSAGE', 'No request')"
expect_failure "INSERT INTO service_requests (id, reference, user_id, service_type, subject) VALUES ('wrong-module', 'wrong-module', 'client-1', 'UNSUPPORTED', 'Bad request')"

mysql "$db" <<'SQL'
START TRANSACTION;
UPDATE service_requests SET status = 'IN_PROGRESS' WHERE id = 'request-1';
INSERT INTO service_request_events (id, service_request_id, event_type, actor_user_id, message)
VALUES ('event-rollback', 'request-1', 'CLIENT_MESSAGE', 'staff-1', 'Should roll back');
ROLLBACK;
SQL
result=$(mysql -N -B "$db" -e "SELECT status, (SELECT count(*) FROM service_request_events WHERE id = 'event-rollback') FROM service_requests WHERE id = 'request-1'")
test "$result" = $'UNDER_REVIEW\t0'
echo "MySQL travel schema, constraints, immutable history, transitions and rollback verified."
