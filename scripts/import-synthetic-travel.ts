import { loadEnvConfig } from "@next/env";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import mysql, { type RowDataPacket } from "mysql2/promise";

loadEnvConfig(process.cwd());

async function main() {
  if (process.env.NODE_ENV === "production" || process.env.TRAVEL_IMPORT_SYNTHETIC !== "true") {
    throw new Error("Synthetic local import requires explicit opt-in and non-production mode.");
  }
  const pgUrl = new URL(process.env.DATABASE_URL ?? "");
  const mysqlUrl = new URL(process.env.MYSQL_TRAVEL_URL ?? "");
  const localHosts = ["localhost", "127.0.0.1", "[::1]", "::1"];
  if (
    !localHosts.includes(pgUrl.hostname) || !localHosts.includes(mysqlUrl.hostname) ||
    !["postgres:", "postgresql:"].includes(pgUrl.protocol) || mysqlUrl.protocol !== "mysql:" ||
    !/^\/fff_hybrid_[0-9a-f]{32}$/.test(pgUrl.pathname) ||
    pgUrl.pathname !== mysqlUrl.pathname
  ) throw new Error("Import requires matching isolated local synthetic database names.");
  const key = process.env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE;
  if (!key) throw new Error("A trusted local MySQL public key is required.");
  const target = await mysql.createConnection({ uri: mysqlUrl.toString(), serverPublicKey: readFileSync(key), timezone: "Z" });
  const source = new Pool({ connectionString: pgUrl.toString() });
  let pg;
  try {
    pg = await source.connect();
  } catch (error) {
    await source.end();
    await target.end();
    throw error;
  }
  try {
    await pg.query("BEGIN");
    await pg.query('LOCK TABLE "user", service_requests, service_request_events, audit_logs IN SHARE MODE');
    const [users, requests, events, audit] = await Promise.all([
      pg.query<{ id: string }>('SELECT id FROM "user"'),
      pg.query("SELECT *, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS created_mysql, to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS updated_mysql FROM service_requests ORDER BY created_at, id"),
      pg.query("SELECT *, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS created_mysql FROM service_request_events ORDER BY created_at, id"),
      pg.query("SELECT *, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS created_mysql FROM audit_logs WHERE target_type = 'service_request' ORDER BY created_at, id"),
    ]);
    const userIds = new Set(users.rows.map((row) => row.id));
    for (const row of requests.rows) {
      if (!userIds.has(row.user_id) || (row.assigned_to_id && !userIds.has(row.assigned_to_id))) throw new Error("Source request has a missing identity.");
    }
    for (const row of [...events.rows, ...audit.rows]) {
      if (row.actor_user_id && !userIds.has(row.actor_user_id)) throw new Error("Source history has a missing identity.");
    }
    await target.beginTransaction();
    for (const table of ["service_requests", "service_request_events", "travel_audit_logs"]) {
      const [rows] = await target.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM \`${table}\``);
      if (rows[0].count !== 0) throw new Error("Target travel tables must be empty.");
    }
    for (const row of requests.rows) {
      await target.execute(
        `INSERT INTO service_requests (id, reference, user_id, module_key, service_type, subject, trip_details, client_summary, status, assigned_to_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SUBMITTED', NULL, ?, ?)`,
        [row.id, row.reference, row.user_id, row.module_key, row.service_type, row.subject,
          row.trip_details === null ? null : JSON.stringify(row.trip_details), row.client_summary, row.created_mysql, row.updated_mysql],
      );
      if (row.status !== "SUBMITTED") {
        if (row.status !== "CANCELLED") {
          await target.execute("UPDATE service_requests SET status = 'UNDER_REVIEW' WHERE id = ?", [row.id]);
        }
        if (row.status !== "UNDER_REVIEW") {
          await target.execute("UPDATE service_requests SET status = ? WHERE id = ?", [row.status, row.id]);
        }
      }
      if (row.assigned_to_id !== null) {
        await target.execute("UPDATE service_requests SET assigned_to_id = ? WHERE id = ?", [row.assigned_to_id, row.id]);
      }
    }
    for (const row of events.rows) {
      await target.execute(
        `INSERT INTO service_request_events (id, service_request_id, event_type, visibility, actor_user_id, from_status, to_status, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [row.id, row.service_request_id, row.event_type, row.visibility, row.actor_user_id, row.from_status, row.to_status, row.message, row.created_mysql],
      );
    }
    for (const row of audit.rows) {
      await target.execute(
        "INSERT INTO travel_audit_logs (id, actor_user_id, action, target_type, target_id, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [row.id, row.actor_user_id, row.action, row.target_type, row.target_id, row.metadata === null ? null : JSON.stringify(row.metadata), row.created_mysql],
      );
    }
    await target.commit();
    await pg.query("COMMIT");
    console.log(`Imported synthetic records: ${requests.rowCount} requests, ${events.rowCount} events, ${audit.rowCount} case audit entries.`);
  } catch (error) {
    await target.rollback().catch(() => undefined);
    await pg.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    pg.release();
    await source.end();
    await target.end();
  }
}

main().catch(() => {
  console.error("Synthetic import failed; no data was written to the source. Details suppressed.");
  process.exitCode = 1;
});
