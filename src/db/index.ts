import "server-only";
import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import { isExperimentalMysqlIdentityEnabled } from "@/db/mysql-auth";

export type AppDatabase = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as typeof globalThis & {
  usotaPool?: Pool;
  usotaDb?: AppDatabase;
};

export function requireVerifiedPostgresTls(connectionString: string) {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("Production DATABASE_URL must be a PostgreSQL URL.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) {
    throw new Error("Production DATABASE_URL must be a PostgreSQL URL.");
  }
  if (url.searchParams.has("host")) {
    throw new Error("Production DATABASE_URL must not override its hostname.");
  }
  if (
    url.searchParams.getAll("sslmode").some((mode) => !["require", "verify-full"].includes(mode)) ||
    url.searchParams.getAll("ssl").some((value) => !["true", "1"].includes(value))
  ) {
    throw new Error("Production DATABASE_URL must require verified TLS.");
  }
  url.searchParams.set("sslmode", "verify-full");
  return url.toString();
}

export function getDb(): AppDatabase {
  if (isExperimentalMysqlIdentityEnabled()) {
    throw new Error("PostgreSQL application paths are unavailable in experimental MySQL identity mode.");
  }
  if (globalForDb.usotaDb) {
    return globalForDb.usotaDb;
  }

  const configuredUrl = process.env.DATABASE_URL;
  if (!configuredUrl) {
    throw new Error("DATABASE_URL is required for database access.");
  }
  if (process.env.NODE_ENV === "production" && process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    throw new Error("Production requires TLS certificate verification.");
  }
  const connectionString = process.env.NODE_ENV === "production"
    ? requireVerifiedPostgresTls(configuredUrl)
    : configuredUrl;

  const pool =
    globalForDb.usotaPool ??
    new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl:
        process.env.NODE_ENV === "production"
          ? { rejectUnauthorized: true }
          : undefined,
    });

  globalForDb.usotaPool = pool;
  globalForDb.usotaDb = drizzle(pool, { schema });
  return globalForDb.usotaDb;
}
