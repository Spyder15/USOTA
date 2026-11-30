import "server-only";
import { readFileSync } from "node:fs";
import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import mysql, { type Pool } from "mysql2/promise";
import * as schema from "./schema";

const state = globalThis as typeof globalThis & {
  fffTravelMysqlPool?: Pool;
  fffTravelMysqlDb?: MySql2Database<typeof schema>;
};

export function isMysqlTravelEnabled() {
  const driver = process.env.TRAVEL_DB_DRIVER;
  if (!driver || driver === "postgres") return false;
  if (driver !== "mysql") throw new Error("Unsupported TRAVEL_DB_DRIVER.");
  if (process.env.NODE_ENV === "production") {
    throw new Error("The experimental MySQL travel backend is local-only.");
  }
  const postgresUrl = process.env.DATABASE_URL;
  if (!postgresUrl || !["localhost", "127.0.0.1", "[::1]", "::1"].includes(new URL(postgresUrl).hostname)) {
    throw new Error("MySQL travel mode requires a local PostgreSQL identity database.");
  }
  return true;
}

export function getTravelMysqlDb() {
  if (!isMysqlTravelEnabled()) throw new Error("MySQL travel backend is not enabled.");
  if (state.fffTravelMysqlDb) return state.fffTravelMysqlDb;
  const url = process.env.MYSQL_TRAVEL_URL;
  if (!url) throw new Error("MYSQL_TRAVEL_URL is required.");
  const parsed = new URL(url);
  if (parsed.protocol !== "mysql:" || !["localhost", "127.0.0.1", "[::1]", "::1"].includes(parsed.hostname)) {
    throw new Error("MySQL travel backend requires a local loopback database.");
  }
  const publicKeyPath = process.env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE;
  if (!publicKeyPath) throw new Error("MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE is required.");
  const pool = mysql.createPool({
    uri: url, connectionLimit: 10, timezone: "Z", serverPublicKey: readFileSync(publicKeyPath),
  });
  state.fffTravelMysqlPool = pool;
  state.fffTravelMysqlDb = drizzle(pool, { schema, mode: "default" });
  return state.fffTravelMysqlDb;
}

export function getTravelMysqlPool() {
  getTravelMysqlDb();
  if (!state.fffTravelMysqlPool) throw new Error("MySQL travel pool is unavailable.");
  return state.fffTravelMysqlPool;
}
