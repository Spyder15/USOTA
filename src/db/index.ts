import "server-only";
import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as typeof globalThis & {
  usotaPool?: Pool;
  usotaDb?: AppDatabase;
};

export function getDb(): AppDatabase {
  if (globalForDb.usotaDb) {
    return globalForDb.usotaDb;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required for database access.");
  }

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
