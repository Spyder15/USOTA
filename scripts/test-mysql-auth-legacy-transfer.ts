import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { transferMysqlIdentities } from "./mysql-identity-transfer";

async function main() {
  const [envFile, name] = process.argv.slice(2);
  if (process.env.NODE_ENV === "production" || !/^fff_auth_test_[a-f0-9]{24}$/.test(name ?? "")) {
    throw new Error("A disposable local identity test database is required.");
  }
  process.loadEnvFile(envFile);
  const pg = new Pool({ connectionString: `postgres://usota_dev@127.0.0.1:5432/${name}` });
  const url = new URL(`mysql://fff_travel_dev@127.0.0.1:3307/${name}`);
  url.password = process.env.MYSQL_DEV_PASSWORD ?? "";
  const target = await mysql.createConnection({
    uri: url.toString(), serverPublicKey: readFileSync(process.env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE!), timezone: "Z",
  });
  const source = await pg.connect();
  try {
    await source.query('ALTER TABLE "user" DROP COLUMN "twoFactorEnabled"');
    let refused = false;
    try { await transferMysqlIdentities(source, target); } catch (error) {
      refused = error instanceof Error && error.message === "Identity source has an incomplete MFA schema.";
    }
    if (!refused) throw new Error("Synthetic incomplete MFA schema was accepted.");
    await source.query('DROP TABLE "twoFactor"');
    await source.query('ALTER TABLE session DROP COLUMN mfa_verified');
    const userId = randomUUID();
    const accountId = randomUUID();
    await source.query(
      'INSERT INTO "user" (id, name, email, role, referral_code) VALUES ($1, $2, $3, $4, $5)',
      [userId, "Synthetic legacy staff", `legacy-${randomUUID()}@example.invalid`, "operations", randomUUID()],
    );
    await source.query(
      'INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ($1, $2, $3, $4, $5)',
      [accountId, userId, "credential", userId, "synthetic-password-hash"],
    );
    await source.query(
      'INSERT INTO "rateLimit" (id, key, count, "lastRequest") VALUES ($1, $2, $3, $4)',
      [randomUUID(), `action:client:${userId}`, 2, "1700000000123"],
    );
    const result = await transferMysqlIdentities(source, target);
    if (result.users !== 1 || result.accounts !== 1 || result.factors !== 0 || result.limits !== 1) {
      throw new Error("Synthetic legacy identity counts did not match.");
    }
    const [users] = await target.query<RowDataPacket[]>(
      "SELECT role, twoFactorEnabled FROM `user` WHERE id = ?", [userId],
    );
    if (users[0]?.role !== "operations" || users[0]?.twoFactorEnabled !== 0) {
      throw new Error("Synthetic legacy identity did not default MFA to disabled.");
    }
    const [accounts] = await target.query<RowDataPacket[]>("SELECT password FROM `account` WHERE id = ?", [accountId]);
    if (accounts[0]?.password !== "synthetic-password-hash") throw new Error("Synthetic legacy password hash did not match.");
    console.log("Legacy pre-MFA identity schema migrated in isolation; incomplete MFA schema rejected.");
  } finally {
    source.release();
    await pg.end();
    await target.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error && /^(A disposable|Synthetic)/.test(error.message)
    ? error.message : "Synthetic legacy identity transfer failed; details suppressed.");
  process.exitCode = 1;
});
