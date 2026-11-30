import { readFileSync } from "node:fs";
import { Pool } from "pg";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { joinLedgerAmount, splitLedgerAmount } from "../src/db/mysql-ledger/amount";

async function main() {
  const [envFile, databaseName] = process.argv.slice(2);
  if (process.env.NODE_ENV === "production" || !/^fff_ledger_test_[a-f0-9]{24}$/.test(databaseName ?? "")) {
    throw new Error("A disposable local synthetic ledger database is required.");
  }
  process.loadEnvFile(envFile);
  const url = new URL("mysql://fff_travel_dev@127.0.0.1:3307/" + databaseName);
  url.password = process.env.MYSQL_DEV_PASSWORD ?? "";
  const db = await mysql.createConnection({
    uri: url.toString(),
    serverPublicKey: readFileSync(process.env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE!),
    timezone: "Z",
  });
  const source = new Pool({ connectionString: `postgres://usota_dev@127.0.0.1:5432/${databaseName}` });
  try {
    const amounts = ["1", "9".repeat(39), "1" + "0".repeat(39), "9".repeat(78), "9".repeat(78)];
    for (const [id, amount] of amounts.entries()) {
      await source.query("INSERT INTO synthetic_amounts (id, amount) VALUES ($1, $2)", [id, amount]);
    }
    const sourceRows = await source.query<{ id: number; amount: string }>("SELECT id, amount::text FROM synthetic_amounts ORDER BY id");
    await db.beginTransaction();
    for (const row of sourceRows.rows) {
      const { high, low } = splitLedgerAmount(row.amount);
      await db.execute("INSERT INTO synthetic_amounts (id, high_part, low_part) VALUES (?, ?, ?)", [row.id, high, low]);
    }
    await db.commit();
    const [rows] = await db.query<RowDataPacket[]>("SELECT high_part, low_part FROM synthetic_amounts ORDER BY id");
    if (rows.some((row, index) => joinLedgerAmount(row.high_part, row.low_part) !== amounts[index])) {
      throw new Error("Synthetic amount round-trip failed.");
    }
    const [totals] = await db.query<RowDataPacket[]>("SELECT SUM(high_part) AS high_total, SUM(low_part) AS low_total FROM synthetic_amounts");
    const total = BigInt(totals[0].high_total) * 10n ** 39n + BigInt(totals[0].low_total);
    if (total !== amounts.reduce((sum, amount) => sum + BigInt(amount), 0n)) throw new Error("Synthetic amount sum failed.");
    await db.beginTransaction();
    await db.execute("INSERT INTO synthetic_amounts (id, high_part, low_part) VALUES (10, 0, 1)");
    await db.rollback();
    const [after] = await db.query<RowDataPacket[]>("SELECT COUNT(*) AS count FROM synthetic_amounts");
    if (after[0].count !== amounts.length) throw new Error("Synthetic amount rollback failed.");
    const high = "9".repeat(39);
    const low = "9".repeat(39);
    await db.execute("CALL synthetic_post_adjustment(?, ?, ?, ?, ?, ?, ?)", ["synthetic-transaction", "synthetic-key", "Synthetic adjustment", "debit", "credit", high, low]);
    const [postings] = await db.query<RowDataPacket[]>("SELECT direction, amount_high, amount_low FROM synthetic_ledger_postings ORDER BY direction");
    if (postings.length !== 2 || postings[0].direction !== "CREDIT" || postings[1].direction !== "DEBIT" ||
        postings.some((row) => joinLedgerAmount(row.amount_high, row.amount_low) !== "9".repeat(78))) {
      throw new Error("Synthetic balanced postings failed.");
    }
    async function mustReject(statement: string, values: string[]) {
      try { await db.execute(statement, values); }
      catch { return; }
      throw new Error("Synthetic ledger guard failed.");
    }
    await mustReject("CALL synthetic_post_adjustment(?, ?, ?, ?, ?, ?, ?)", ["duplicate", "synthetic-key", "Synthetic adjustment", "debit", "credit", high, low]);
    await mustReject("CALL synthetic_post_adjustment(?, ?, ?, ?, ?, ?, ?)", ["wrong-token", "wrong-token-key", "Synthetic adjustment", "debit", "wrong-token", high, low]);
    await mustReject("CALL synthetic_post_adjustment(?, ?, ?, ?, ?, ?, ?)", ["zero", "zero-key", "Synthetic adjustment", "debit", "credit", "0", "0"]);
    await db.query("SET SESSION sql_mode = ''");
    for (const invalid of ["1".repeat(40), "-1", "1.5", "1 "]) {
      await mustReject("CALL synthetic_post_adjustment(?, ?, ?, ?, ?, ?, ?)", ["invalid", "invalid-key", "Synthetic adjustment", "debit", "credit", invalid, "0"]);
    }
    await mustReject("INSERT INTO synthetic_ledger_transactions (id, idempotency_key, reason) VALUES (?, ?, ?)", ["direct", "direct-key", "Synthetic adjustment"]);
    const second = await mysql.createConnection({
      uri: url.toString(),
      serverPublicKey: readFileSync(process.env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE!),
      timezone: "Z",
    });
    try {
      const attempts = await Promise.allSettled([db, second].map((connection, index) =>
        connection.execute("CALL synthetic_post_adjustment(?, ?, ?, ?, ?, ?, ?)", [`concurrent-${index}`, "concurrent-key", "Synthetic adjustment", "debit", "credit", "0", "1"]),
      ));
      if (attempts.filter((attempt) => attempt.status === "fulfilled").length !== 1) throw new Error("Synthetic ledger idempotency failed.");
    } finally { await second.end(); }
    const [state] = await db.query<RowDataPacket[]>("SELECT (SELECT COUNT(*) FROM synthetic_ledger_transactions) AS transactions, (SELECT COUNT(*) FROM synthetic_ledger_postings) AS postings, (SELECT COUNT(*) FROM synthetic_ledger_audit) AS audits");
    if (state[0].transactions !== 2 || state[0].postings !== 4 || state[0].audits !== 2) throw new Error("Synthetic ledger rollback failed.");
    console.log("Synthetic amount migration, exact aggregation, balanced adjustment, access guards and rollback verified.");
  } finally {
    await source.end();
    await db.end();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error && /^(A disposable|Synthetic amount|Synthetic balanced|Synthetic ledger)/.test(error.message)
    ? error.message
    : "Synthetic ledger test failed; database details were suppressed.";
  console.error(message);
  process.exitCode = 1;
});
