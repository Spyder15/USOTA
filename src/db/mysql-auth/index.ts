import "server-only";
import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import { getTravelMysqlPool } from "@/db/mysql-travel";
import { schema } from "./schema";

const state = globalThis as typeof globalThis & {
  fffExperimentalMysqlAuthDb?: MySql2Database<typeof schema>;
};

export function isExperimentalMysqlIdentityEnabled() {
  const flag = process.env.EXPERIMENTAL_MYSQL_IDENTITY;
  if (!flag || flag === "false") return false;
  if (flag !== "true") throw new Error("Unsupported EXPERIMENTAL_MYSQL_IDENTITY.");
  if (process.env.NODE_ENV === "production" || process.env.TRAVEL_DB_DRIVER !== "mysql") {
    throw new Error("Experimental MySQL identity requires local MySQL travel mode.");
  }
  let url: URL;
  try {
    url = new URL(process.env.MYSQL_TRAVEL_URL ?? "");
  } catch {
    throw new Error("Experimental MySQL identity requires a disposable local application test database.");
  }
  if (
    url.protocol !== "mysql:" ||
    !["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname) ||
    !/^\/fff_app_test_[a-f0-9]{32}$/.test(url.pathname)
  ) {
    throw new Error("Experimental MySQL identity requires a disposable local application test database.");
  }
  return true;
}

export function getExperimentalMysqlAuthDb() {
  if (!isExperimentalMysqlIdentityEnabled()) throw new Error("Experimental MySQL identity is not enabled.");
  if (!state.fffExperimentalMysqlAuthDb) {
    state.fffExperimentalMysqlAuthDb = drizzle(getTravelMysqlPool(), { schema, mode: "default" });
  }
  return state.fffExperimentalMysqlAuthDb;
}
