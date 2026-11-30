import { loadEnvConfig } from "@next/env";
import { defineConfig, devices } from "@playwright/test";

loadEnvConfig(process.cwd());

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl || !["localhost", "127.0.0.1", "[::1]", "::1"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("Browser tests require a local loopback DATABASE_URL. Never run them against production.");
}
if (process.env.NODE_ENV === "production") {
  throw new Error("Browser tests cannot run with NODE_ENV=production.");
}
if (process.env.TRAVEL_DB_DRIVER === "mysql") {
  const mysqlUrl = process.env.MYSQL_TRAVEL_URL;
  if (!mysqlUrl || !["localhost", "127.0.0.1", "[::1]", "::1"].includes(new URL(mysqlUrl).hostname)) {
    throw new Error("MySQL browser tests require a local loopback database.");
  }
}

const port = process.env.E2E_PORT ?? "3100";
const baseURL = `http://127.0.0.1:${port}`;
process.env.BETTER_AUTH_URL = baseURL;
process.env.APP_URL = baseURL;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 10_000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
    env: {
      USOTA_E2E_TEST: "true",
      NEXT_DIST_DIR: ".next-e2e",
    },
    url: baseURL,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
