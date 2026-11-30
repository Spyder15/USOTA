import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { createAuth } from "../src/lib/auth";
import { consumeMysqlActionLimit } from "../src/lib/action-rate-limit";
import { schema } from "../src/db/mysql-auth/schema";

async function main() {
  const [envFile, databaseName] = process.argv.slice(2);
  if (process.env.NODE_ENV === "production" || !/^fff_auth_test_[a-f0-9]{24}$/.test(databaseName ?? "")) {
    throw new Error("A disposable local test database is required.");
  }
  process.loadEnvFile(envFile);
  process.env.PII_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.USOTA_E2E_TEST = "false";
  const url = new URL("mysql://fff_travel_dev@127.0.0.1:3307/" + databaseName);
  url.password = process.env.MYSQL_DEV_PASSWORD ?? "";
  const pool = mysql.createPool({ uri: url.toString(), serverPublicKey: readFileSync(process.env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE!), timezone: "Z" });
  const db = drizzle(pool, { schema, mode: "default" });
  const baseURL = "http://localhost:3000";
  const auth = createAuth({ database: db, secret: randomBytes(32).toString("base64"), baseURL, experimentalMysql: true });
  const password = `Synthetic-${randomUUID()}!`;
  const email = `mysql-${randomUUID()}@example.invalid`;
  let cookies = "";
  async function post(path: string, body: Record<string, string>) {
    const response = await auth.handler(new Request(`${baseURL}/api/auth${path}`, {
      method: "POST",
      headers: { origin: baseURL, "content-type": "application/json", ...(cookies ? { cookie: cookies } : {}) },
      body: JSON.stringify(body),
    }));
    const updates = response.headers.getSetCookie().map((value) => value.split(";")[0]);
    if (updates.length) {
      const jar = new Map(cookies.split("; ").filter(Boolean).map((value) => {
        const index = value.indexOf("=");
        return [value.slice(0, index), value.slice(index + 1)];
      }));
      for (const value of updates) {
        const index = value.indexOf("=");
        if (value.slice(index + 1)) jar.set(value.slice(0, index), value.slice(index + 1));
        else jar.delete(value.slice(0, index));
      }
      cookies = [...jar].map(([key, value]) => `${key}=${value}`).join("; ");
    }
    return response;
  }
  function code(secret: string) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const bits = [...secret].map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0")).join("");
    const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((value) => parseInt(value, 2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const hash = createHmac("sha1", key).update(counter).digest();
    return String((hash.readUInt32BE(hash[hash.length - 1] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
  }
  try {
    const limitUser = randomUUID();
    const now = Date.now();
    const attempts = await Promise.all(
      Array.from({ length: 40 }, () => consumeMysqlActionLimit(pool, limitUser, "client", now)),
    );
    if (attempts.filter(Boolean).length !== 30) throw new Error("Concurrent action rate limit failed");
    if (!(await consumeMysqlActionLimit(pool, limitUser, "operations", now))) throw new Error("Action rate categories were not isolated");
    if (await consumeMysqlActionLimit(pool, limitUser, "client", now + 59_999)) throw new Error("Action rate window expired early");
    if (!(await consumeMysqlActionLimit(pool, limitUser, "client", now + 60_000))) throw new Error("Action rate window did not reset");
    const mfaAttempts = await Promise.all(
      Array.from({ length: 6 }, () => consumeMysqlActionLimit(pool, limitUser, "mfa", now)),
    );
    if (mfaAttempts.filter(Boolean).length !== 5) throw new Error("MFA action rate limit failed");

    const signup = await post("/sign-up/email", { name: "Synthetic client", email, password, phone: "+15555550199", role: "admin" });
    if (signup.status !== 200) throw new Error(`Synthetic signup failed (${signup.status})`);
    const [rows] = await pool.query<mysql.RowDataPacket[]>("SELECT u.role, u.phone, a.password FROM user u JOIN account a ON a.userId = u.id WHERE u.email = ?", [email]);
    if (rows.length !== 1 || rows[0].role !== "user" || rows[0].password === password || rows[0].phone === "+15555550199") throw new Error("Password or PII protection failed");
    const enable = await post("/two-factor/enable", { password });
    if (enable.status !== 200) throw new Error(`MFA enrollment failed (${enable.status})`);
    const enrollment = await enable.json() as { totpURI: string; backupCodes: string[] };
    const secret = new URL(enrollment.totpURI).searchParams.get("secret");
    if (!secret) throw new Error("MFA enrollment did not return a secret");
    const verify = await post("/two-factor/verify-totp", { code: code(secret) });
    if (verify.status !== 200) throw new Error(`MFA enrollment verification failed (${verify.status})`);
    await post("/sign-out", {});
    const badLogin = await post("/sign-in/email", { email, password: "wrong-password-123" });
    if (badLogin.ok) throw new Error("Incorrect password was accepted");
    const login = await post("/sign-in/email", { email, password });
    if (login.status !== 200 || !(await login.json() as { twoFactorRedirect?: boolean }).twoFactorRedirect) throw new Error("MFA login challenge missing");
    const [mfaUsers] = await pool.query<mysql.RowDataPacket[]>("SELECT id FROM user WHERE email=?", [email]);
    await pool.query("UPDATE user SET account_status='SUSPENDED' WHERE id=?", [mfaUsers[0].id]);
    const suspendedChallenge = await post("/two-factor/verify-totp", { code: code(secret) });
    if (suspendedChallenge.ok) throw new Error("Suspended MySQL account completed an MFA challenge");
    await pool.query("UPDATE user SET account_status='ACTIVE' WHERE id=?", [mfaUsers[0].id]);
    await pool.query("DELETE FROM rateLimit");
    cookies = "";
    if ((await post("/sign-in/email", { email, password: "wrong-password-123" })).ok) throw new Error("Incorrect password was accepted");
    const retryLogin = await post("/sign-in/email", { email, password });
    if (retryLogin.status !== 200 || !(await retryLogin.json() as { twoFactorRedirect?: boolean }).twoFactorRedirect) throw new Error("MFA login challenge missing after reactivation");
    const challenge = await post("/two-factor/verify-totp", { code: code(secret) });
    if (challenge.status !== 200) throw new Error(`MFA login verification failed (${challenge.status})`);
    const session = await auth.handler(new Request(`${baseURL}/api/auth/get-session`, { headers: { cookie: cookies } }));
    if ((await session.json() as { user?: { email?: string } } | null)?.user?.email !== email) throw new Error("Verified login did not create a session");
    const recoveryCode = enrollment.backupCodes[0];
    if (!recoveryCode) throw new Error("MFA recovery code missing");
    await post("/sign-out", {});
    const recoveryLogin = await post("/sign-in/email", { email, password });
    if (!recoveryLogin.ok || !(await recoveryLogin.json() as { twoFactorRedirect?: boolean }).twoFactorRedirect) throw new Error("MFA recovery challenge missing");
    if (!(await post("/two-factor/verify-backup-code", { code: recoveryCode })).ok) throw new Error("Recovery code was rejected");
    await post("/sign-out", {});
    const [limits] = await pool.query<mysql.RowDataPacket[]>("SELECT COUNT(*) AS count FROM rateLimit");
    if (!limits[0].count) throw new Error("Database-backed authentication rate limits were not recorded");
    if ((await post("/sign-in/email", { email, password })).status !== 429) throw new Error("MFA login rate limit was not enforced");
    await pool.query("DELETE FROM rateLimit");
    const reuseLogin = await post("/sign-in/email", { email, password });
    if (!reuseLogin.ok || !(await reuseLogin.json() as { twoFactorRedirect?: boolean }).twoFactorRedirect) throw new Error(`MFA reuse challenge missing (${reuseLogin.status})`);
    const reuse = await post("/two-factor/verify-backup-code", { code: recoveryCode });
    if (![400, 401].includes(reuse.status)) throw new Error("Recovery code reuse was not rejected as invalid");
    await pool.query("DELETE FROM rateLimit");
    cookies = "";
    const suspendedEmail = `mysql-suspended-${randomUUID()}@example.invalid`;
    const suspendedSignup = await post("/sign-up/email", { name: "Synthetic client", email: suspendedEmail, password, phone: "+15555550199" });
    if (!suspendedSignup.ok) throw new Error("Synthetic signup for suspension test failed");
    const suspendedUser = await suspendedSignup.json() as { user: { id: string } };
    await pool.query("UPDATE user SET account_status='SUSPENDED' WHERE id=?", [suspendedUser.user.id]);
    await pool.query("DELETE FROM session WHERE userId=?", [suspendedUser.user.id]);
    cookies = "";
    const suspendedLogin = await post("/sign-in/email", { email: suspendedEmail, password });
    if (suspendedLogin.status !== 403) throw new Error("Suspended MySQL account sign-in was not rejected");
    const [suspendedSessions] = await pool.query<mysql.RowDataPacket[]>("SELECT COUNT(*) AS count FROM session WHERE userId=?", [suspendedUser.user.id]);
    if (suspendedSessions[0].count !== 0) throw new Error("Suspended MySQL account received a session");
    await pool.query("UPDATE user SET account_status='ACTIVE' WHERE id=?", [suspendedUser.user.id]);
    if (!(await post("/sign-in/email", { email: suspendedEmail, password })).ok) throw new Error("Reactivated MySQL account sign-in failed");
    console.log("MySQL synthetic signup, PII and password protection, MFA, recovery and auth/action limits verified.");
  } finally { await pool.end(); }
}

main().catch((error: unknown) => {
  const message = error instanceof Error && /^(Synthetic signup|Password or PII|MFA|Incorrect password|Verified login|Recovery code|Database-backed|Concurrent action|Action rate)/.test(error.message)
    ? error.message
    : "MySQL authentication test failed; database details were suppressed.";
  console.error(message);
  process.exitCode = 1;
});
