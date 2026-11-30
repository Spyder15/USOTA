import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzleMysql } from "drizzle-orm/mysql2";
import { Pool } from "pg";
import mysql from "mysql2/promise";
import { createAuth } from "../src/lib/auth";
import { schema as pgSchema } from "../src/db/schema";
import { schema as mysqlSchema } from "../src/db/mysql-auth/schema";
import { transferMysqlIdentities } from "./mysql-identity-transfer";

async function main() {
  const [envFile, name] = process.argv.slice(2);
  if (process.env.NODE_ENV === "production" || !/^fff_auth_test_[a-f0-9]{24}$/.test(name ?? "")) {
    throw new Error("A disposable local synthetic identity database is required.");
  }
  process.loadEnvFile(envFile);
  process.env.PII_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.USOTA_E2E_TEST = "true";
  const pg = new Pool({ connectionString: `postgres://usota_dev@127.0.0.1:5432/${name}` });
  const url = new URL("mysql://fff_travel_dev@127.0.0.1:3307/" + name);
  url.password = process.env.MYSQL_DEV_PASSWORD ?? "";
  const my = mysql.createPool({ uri: url.toString(), serverPublicKey: readFileSync(process.env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE!), timezone: "Z" });
  const secret = randomBytes(32).toString("base64");
  const baseURL = "http://localhost:3000";
  const source = createAuth({ database: drizzlePg(pg, { schema: pgSchema }), secret, baseURL });
  const target = createAuth({ database: drizzleMysql(my, { schema: mysqlSchema, mode: "default" }), secret, baseURL, experimentalMysql: true });

  function requester(auth: typeof source) {
    let cookies = "";
    return {
      get cookies() { return cookies; },
      async post(path: string, body: Record<string, string>) {
        const response = await auth.handler(new Request(`${baseURL}/api/auth${path}`, {
          method: "POST",
          headers: { origin: baseURL, "content-type": "application/json", ...(cookies ? { cookie: cookies } : {}) },
          body: JSON.stringify(body),
        }));
        const jar = new Map(cookies.split("; ").filter(Boolean).map((value) => {
          const index = value.indexOf("=");
          return [value.slice(0, index), value.slice(index + 1)];
        }));
        for (const header of response.headers.getSetCookie()) {
          const value = header.split(";")[0];
          const index = value.indexOf("=");
          if (value.slice(index + 1)) jar.set(value.slice(0, index), value.slice(index + 1));
          else jar.delete(value.slice(0, index));
        }
        cookies = [...jar].map(([key, value]) => `${key}=${value}`).join("; ");
        return response;
      },
    };
  }
  function totp(value: string) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const bits = [...value].map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0")).join("");
    const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((part) => parseInt(part, 2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const hash = createHmac("sha1", key).update(counter).digest();
    return String((hash.readUInt32BE(hash[hash.length - 1] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
  }
  const email = `transfer-${randomUUID()}@example.invalid`;
  const password = `Synthetic-${randomUUID()}!`;
  const client = requester(source);
  try {
    if (!(await client.post("/sign-up/email", { name: "Synthetic transfer user", email, password, phone: "+15555550199" })).ok) throw new Error("Synthetic source signup failed.");
    const enable = await client.post("/two-factor/enable", { password });
    if (!enable.ok) throw new Error("Synthetic source MFA setup failed.");
    const enrollment = await enable.json() as { totpURI: string };
    const factor = new URL(enrollment.totpURI).searchParams.get("secret");
    if (!factor || !(await client.post("/two-factor/verify-totp", { code: totp(factor) })).ok) throw new Error("Synthetic source MFA verification failed.");
    await pg.query('UPDATE "user" SET role = $1 WHERE email = $2', ["operations", email]);
    const second = requester(source);
    const secondEmail = `transfer-${randomUUID()}@example.invalid`;
    if (!(await second.post("/sign-up/email", { name: "Synthetic referral", email: secondEmail, password, phone: "+15555550199" })).ok) throw new Error("Synthetic referral signup failed.");
    await pg.query('UPDATE "user" SET referred_by_id = (SELECT id FROM "user" WHERE email = $1) WHERE email = $2', [email, secondEmail]);
    await pg.query('UPDATE "twoFactor" SET "lockedUntil" = $1 WHERE "userId" = (SELECT id FROM "user" WHERE email = $2)', ["2020-01-02T03:04:05.123456Z", email]);
    await pg.query('INSERT INTO "rateLimit" (id, key, count, "lastRequest") VALUES ($1, $2, $3, $4)', [randomUUID(), `action:client:${randomUUID()}`, 4, "1700000000123"]);

    const pgClient = await pg.connect();
    const targetConnection = await my.getConnection();
    try {
      const [modes] = await targetConnection.query<mysql.RowDataPacket[]>("SELECT @@SESSION.sql_mode AS mode");
      await targetConnection.query("SET SESSION sql_mode = ''");
      let failed = false;
      try { await transferMysqlIdentities(pgClient, targetConnection); } catch { failed = true; }
      await targetConnection.query("SET SESSION sql_mode = ?", [modes[0].mode]);
      if (!failed) throw new Error("Synthetic non-strict target was accepted.");
      await targetConnection.query("ALTER TABLE `rateLimit` MODIFY `key` varchar(128) NOT NULL, ENGINE = MyISAM");
      failed = false;
      try { await transferMysqlIdentities(pgClient, targetConnection); } catch { failed = true; }
      await targetConnection.query("ALTER TABLE `rateLimit` MODIFY `key` varchar(255) NOT NULL, ENGINE = InnoDB");
      if (!failed) throw new Error("Synthetic nontransactional target was accepted.");
      await pgClient.query('UPDATE "user" SET name = $1 WHERE email = $2', ["Synthetic staff  ", email]);
      await targetConnection.query("ALTER TABLE `user` MODIFY `name` CHAR(100) NOT NULL");
      let mismatchRejected = false;
      try {
        await transferMysqlIdentities(pgClient, targetConnection);
      } catch (error) {
        mismatchRejected = error instanceof Error && error.message === "Identity import verification failed.";
      }
      const [afterMismatch] = await targetConnection.query<mysql.RowDataPacket[]>("SELECT COUNT(*) AS count FROM `user`");
      await targetConnection.query("ALTER TABLE `user` MODIFY `name` TEXT NOT NULL");
      if (!mismatchRejected || afterMismatch[0].count !== 0) throw new Error("Synthetic identity mismatch was not rolled back.");
      const oversizedId = "z".repeat(129);
      await pgClient.query('INSERT INTO account (id, "accountId", "providerId", "userId") SELECT $1, $2, $3, id FROM "user" WHERE email = $4', [oversizedId, randomUUID(), "synthetic", email]);
      failed = false;
      try { await transferMysqlIdentities(pgClient, targetConnection); } catch { failed = true; }
      const [afterFailure] = await targetConnection.query<mysql.RowDataPacket[]>("SELECT (SELECT COUNT(*) FROM `user`) AS users, (SELECT COUNT(*) FROM `account`) AS accounts");
      if (!failed || afterFailure[0].users !== 0 || afterFailure[0].accounts !== 0) throw new Error("Synthetic failed transfer did not roll back.");
      await pgClient.query('DELETE FROM account WHERE id = $1', [oversizedId]);
      const copied = await transferMysqlIdentities(pgClient, targetConnection);
      if (copied.users !== 2 || copied.accounts !== 2 || copied.factors !== 1 || copied.limits !== 1) throw new Error("Synthetic identity counts do not match.");
      const [referrals] = await targetConnection.query<mysql.RowDataPacket[]>("SELECT referrer.email AS referrer FROM `user` child JOIN `user` referrer ON child.referred_by_id = referrer.id WHERE child.email = ?", [secondEmail]);
      if (referrals[0]?.referrer !== email) throw new Error("Synthetic referral transfer failed.");
      const [locked] = await targetConnection.query<mysql.RowDataPacket[]>("SELECT DATE_FORMAT(lockedUntil, '%Y-%m-%d %H:%i:%s.%f') AS value FROM `twoFactor`");
      if (locked[0]?.value !== "2020-01-02 03:04:05.123456") throw new Error("Synthetic MFA timestamp transfer failed.");
      const [limits] = await targetConnection.query<mysql.RowDataPacket[]>("SELECT count, lastRequest FROM `rateLimit`");
      if (limits[0]?.count !== 4 || String(limits[0]?.lastRequest) !== "1700000000123") throw new Error("Synthetic rate limit transfer failed.");
      failed = false;
      try { await transferMysqlIdentities(pgClient, targetConnection); } catch { failed = true; }
      if (!failed) throw new Error("Synthetic nonempty target was accepted.");
    } finally { targetConnection.release(); pgClient.release(); }
    const oldSession = await target.handler(new Request(`${baseURL}/api/auth/get-session`, { headers: { cookie: client.cookies } }));
    if (await oldSession.json()) throw new Error("Synthetic source session was accepted after transfer.");
    const migrated = requester(target);
    const login = await migrated.post("/sign-in/email", { email, password });
    if (!login.ok || !(await login.json() as { twoFactorRedirect?: boolean }).twoFactorRedirect) throw new Error("Synthetic migrated login did not require MFA.");
    if (!(await migrated.post("/two-factor/verify-totp", { code: totp(factor) })).ok) throw new Error("Synthetic migrated MFA verification failed.");
    const session = await target.handler(new Request(`${baseURL}/api/auth/get-session`, { headers: { cookie: migrated.cookies } }));
    const migratedSession = await session.json() as { user?: { email?: string; role?: string } } | null;
    if (migratedSession?.user?.email !== email || migratedSession.user.role !== "operations") throw new Error("Synthetic migrated session or role failed.");
    console.log("Synthetic identities, referrals, MFA, rate limits, rollback and nonempty-target rejection verified.");
  } finally { await my.end(); await pg.end(); }
}

main().catch((error: unknown) => {
  const message = error instanceof Error && /^(A disposable|Synthetic)/.test(error.message)
    ? error.message
    : `Synthetic identity transfer test failed (${(error as { code?: string })?.code ?? "unknown"}); database details were suppressed.`;
  console.error(message);
  process.exitCode = 1;
});
