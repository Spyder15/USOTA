import { readFileSync } from "node:fs";
import { Pool } from "pg";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { joinLedgerAmount, splitLedgerAmount } from "../src/db/mysql-ledger/amount";

async function main() {
  const [envFile, name, mode] = process.argv.slice(2);
  if (process.env.NODE_ENV === "production" || !/^fff_ledger_test_[a-f0-9]{24}$/.test(name ?? "") || !["failure", "success"].includes(mode)) {
    throw new Error("A disposable local synthetic ledger database is required.");
  }
  process.loadEnvFile(envFile);
  const source = new Pool({ connectionString: `postgres://usota_dev@127.0.0.1:5432/${name}` });
  const url = new URL("mysql://fff_travel_dev@127.0.0.1:3307/" + name);
  url.password = process.env.MYSQL_DEV_PASSWORD ?? "";
  const target = await mysql.createConnection({ uri: url.toString(), serverPublicKey: readFileSync(process.env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE!), timezone: "Z" });
  const pg = await source.connect();
  const tables = ["snapshot_ledger_accounts", "snapshot_ledger_transactions", "snapshot_ledger_postings"];
  try {
    await pg.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const accounts = (await pg.query(`SELECT id, code, label, account_type, owner_user_id, asset_code, token_decimals, network, token_contract, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS created_at FROM ledger_accounts ORDER BY id`)).rows;
    const transactions = (await pg.query(`SELECT id, event_type, status, idempotency_key, source_type, source_id, reason, created_by, verified_by, to_char(verified_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS verified_at, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS created_at FROM ledger_transactions ORDER BY id`)).rows;
    const postings = (await pg.query(`SELECT id, transaction_id, account_id, direction, amount_base_units::text AS amount_base_units, asset_code, token_decimals, network, token_contract, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS created_at FROM ledger_postings ORDER BY id`)).rows;
    if (accounts.length !== 2 || transactions.length !== 1 || postings.length !== 2) throw new Error("Synthetic source ledger fixture mismatch.");
    async function copy() {
      await target.beginTransaction();
      try {
        for (const table of tables) {
          const [rows] = await target.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM \`${table}\``);
          if (rows[0].count !== 0) throw new Error("Synthetic target ledger must be empty.");
        }
        for (const row of accounts) await target.execute(
          "INSERT INTO snapshot_ledger_accounts (id, code, label, account_type, owner_user_id, asset_code, token_decimals, network, token_contract, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          [row.id, row.code, row.label, row.account_type, row.owner_user_id, row.asset_code, row.token_decimals, row.network, row.token_contract, row.created_at],
        );
        for (const row of transactions) await target.execute(
          "INSERT INTO snapshot_ledger_transactions (id, event_type, status, idempotency_key, source_type, source_id, reason, created_by, verified_by, verified_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          [row.id, row.event_type, row.status, row.idempotency_key, row.source_type, row.source_id, row.reason, row.created_by, row.verified_by, row.verified_at, row.created_at],
        );
        for (const row of postings) {
          const amount = splitLedgerAmount(row.amount_base_units);
          await target.execute(
            "INSERT INTO snapshot_ledger_postings (id, transaction_id, account_id, direction, amount_high, amount_low, asset_code, token_decimals, network, token_contract, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [row.id, row.transaction_id, row.account_id, row.direction, amount.high, amount.low, row.asset_code, row.token_decimals, row.network, row.token_contract, row.created_at],
          );
        }
        await target.commit();
      } catch (error) {
        await target.rollback();
        throw error;
      }
    }
    if (mode === "failure") {
      let failed = false;
      try { await copy(); } catch (error) { failed = (error as { code?: string }).code === "ER_SIGNAL_EXCEPTION"; }
      if (!failed) throw new Error("Synthetic ledger failure injection failed.");
      for (const table of tables) {
        const [rows] = await target.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM \`${table}\``);
        if (rows[0].count !== 0) throw new Error("Synthetic ledger transfer rollback failed.");
      }
      console.log("Synthetic ledger snapshot write failure rolled back.");
    } else {
      await copy();
      const [savedAccounts] = await target.query<RowDataPacket[]>(`SELECT id, code, label, account_type, owner_user_id, asset_code, token_decimals, network, token_contract, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at FROM snapshot_ledger_accounts ORDER BY id`);
      const [savedTransactions] = await target.query<RowDataPacket[]>(`SELECT id, event_type, status, idempotency_key, source_type, source_id, reason, created_by, verified_by, DATE_FORMAT(verified_at, '%Y-%m-%d %H:%i:%s.%f') AS verified_at, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at FROM snapshot_ledger_transactions ORDER BY id`);
      const [savedPostings] = await target.query<RowDataPacket[]>(`SELECT id, transaction_id, account_id, direction, amount_high, amount_low, asset_code, token_decimals, network, token_contract, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at FROM snapshot_ledger_postings ORDER BY id`);
      const normalized = savedPostings.map(({ amount_high, amount_low, ...row }) => ({
        id: row.id, transaction_id: row.transaction_id, account_id: row.account_id, direction: row.direction,
        amount_base_units: joinLedgerAmount(amount_high, amount_low), asset_code: row.asset_code, token_decimals: row.token_decimals,
        network: row.network, token_contract: row.token_contract, created_at: row.created_at,
      }));
      if (JSON.stringify(savedAccounts) !== JSON.stringify(accounts) || JSON.stringify(savedTransactions) !== JSON.stringify(transactions) || JSON.stringify(normalized) !== JSON.stringify(postings)) {
        throw new Error("Synthetic ledger snapshot does not match the source.");
      }
      let refused = false;
      try { await copy(); } catch (error) { refused = error instanceof Error && error.message === "Synthetic target ledger must be empty."; }
      if (!refused) throw new Error("Synthetic ledger nonempty-target guard failed.");
      console.log("Synthetic ledger accounts, transactions, 78-digit postings and microsecond timestamps copied and compared.");
    }
    await pg.query("COMMIT");
  } catch (error) {
    await pg.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { pg.release(); await source.end(); await target.end(); }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error && /^(A disposable|Synthetic)/.test(error.message) ? error.message : "Synthetic ledger transfer failed; database details were suppressed.");
  process.exitCode = 1;
});
