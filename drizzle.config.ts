import { loadEnvConfig } from "@next/env";
import { defineConfig } from "drizzle-kit";
import { requireSafeMigrationUrl } from "./src/db/migration-url";

loadEnvConfig(process.cwd());

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    "DATABASE_URL is required for Drizzle migrations. Configure it in .env.local.",
  );
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: requireSafeMigrationUrl(databaseUrl),
  },
});
