import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { readFileSync } from "node:fs";
import { schema } from "../src/db/mysql-auth/schema";
import { createAuth } from "../src/lib/auth";

async function main() {
  const [envFile, name] = process.argv.slice(2);
  if (process.env.NODE_ENV === "production" || !/^fff_app_test_[a-f0-9]{32}$/.test(name ?? "")) {
    throw new Error("A disposable local MySQL application test database is required.");
  }
  process.loadEnvFile(envFile);
  const url = new URL(`mysql://fff_travel_dev@127.0.0.1:3307/${name}`);
  if (!process.env.MYSQL_DEV_PASSWORD || !process.env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE) {
    throw new Error("Local MySQL test credentials and public key are required.");
  }
  url.password = process.env.MYSQL_DEV_PASSWORD;
  const port = await new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") return reject(new Error("Cannot allocate a test port."));
      server.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
  const secret = randomBytes(32).toString("base64");
  const password = `Synthetic-${randomBytes(24).toString("hex")}!`;
  process.env.PII_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.USOTA_E2E_TEST = "true";
  const pool = mysql.createPool({
    uri: url.toString(), serverPublicKey: readFileSync(process.env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE), timezone: "Z",
  });
  try {
    const baseURL = `http://127.0.0.1:${port}`;
    const auth = createAuth({ database: drizzle(pool, { schema, mode: "default" }), secret, baseURL, experimentalMysql: true });
    const signup = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { origin: baseURL, "content-type": "application/json" },
      body: JSON.stringify({ name: "Synthetic Admin", email: "admin@usota.test", password, phone: "+15555550199" }),
    }));
    if (!signup.ok) throw new Error("Synthetic administrator setup failed.");
    await pool.execute("UPDATE `user` SET role = 'admin' WHERE email = ?", ["admin@usota.test"]);
  } finally {
    await pool.end();
  }
  const result = spawnSync("./node_modules/.bin/playwright", ["test", "e2e/mysql-app.spec.ts", "e2e/account-and-admin.spec.ts"], {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: "postgres://unused@127.0.0.1:5432/fff_unused",
      MYSQL_TRAVEL_URL: url.toString(),
      TRAVEL_DB_DRIVER: "mysql",
      EXPERIMENTAL_MYSQL_IDENTITY: "true",
      AUTH_SECRET: secret,
      DEV_ADMIN_PASSWORD: password,
      E2E_PORT: String(port),
    },
  });
  if (result.error || result.status !== 0) throw new Error("MySQL application browser test failed.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "MySQL application browser test failed.");
  process.exitCode = 1;
});
