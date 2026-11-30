import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { getDb, requireVerifiedPostgresTls } from "@/db";
import { getTravelMysqlDb, isMysqlTravelEnabled } from "@/db/mysql-travel";
import { isExperimentalMysqlIdentityEnabled } from "@/db/mysql-auth";
import { createAuth, getAuth } from "./auth";
import { getPiiEncryptionKey } from "./pii";

describe("required development secrets", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("binds the local PostgreSQL container only to loopback", () => {
    const compose = readFileSync("compose.yaml", "utf8");
    const postgres = compose.split(/^  mysql-travel:/m)[0];
    const ports = postgres.match(/^    ports:\n((?:      - .+\n)+)/m)?.[1].trim().split("\n");
    expect(ports).toEqual(['- "127.0.0.1:5432:5432"']);
    expect(postgres).toContain("POSTGRES_PASSWORD: ${POSTGRES_DEV_PASSWORD:-}");
  });

  describe("experimental hybrid backend safeguards", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("uses PostgreSQL by default and rejects unknown drivers", () => {
      vi.stubEnv("TRAVEL_DB_DRIVER", "");
      expect(isMysqlTravelEnabled()).toBe(false);
      vi.stubEnv("TRAVEL_DB_DRIVER", "typo");
      expect(() => isMysqlTravelEnabled()).toThrow("Unsupported TRAVEL_DB_DRIVER.");
    });

    it("rejects production or remote identity databases", () => {
      vi.stubEnv("TRAVEL_DB_DRIVER", "mysql");
      vi.stubEnv("NODE_ENV", "production");
      expect(() => isMysqlTravelEnabled()).toThrow("local-only");
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("DATABASE_URL", "postgres://user:pass@example.invalid/database");
      expect(() => isMysqlTravelEnabled()).toThrow("local PostgreSQL");
    });

    it("rejects remote MySQL and missing pinned keys", () => {
      vi.stubEnv("TRAVEL_DB_DRIVER", "mysql");
      vi.stubEnv("DATABASE_URL", "postgres://user:pass@127.0.0.1/local");
      vi.stubEnv("MYSQL_TRAVEL_URL", "mysql://user:pass@example.invalid/database");
      expect(() => getTravelMysqlDb()).toThrow("local loopback");
      vi.stubEnv("MYSQL_TRAVEL_URL", "mysql://user:pass@127.0.0.1/local");
      vi.stubEnv("MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE", "");
      expect(() => getTravelMysqlDb()).toThrow("MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE");
    });

    it("rejects experimental MySQL authentication in production", () => {
      vi.stubEnv("NODE_ENV", "production");
      expect(() => createAuth({
        database: {} as Parameters<typeof createAuth>[0]["database"],
        secret: "test-auth-secret-that-is-at-least-32-characters",
        baseURL: "https://example.invalid",
        experimentalMysql: true,
      })).toThrow("Experimental MySQL authentication is unavailable in production.");
    });

    it("allows experimental MySQL identity only for disposable local test databases", () => {
      vi.stubEnv("EXPERIMENTAL_MYSQL_IDENTITY", "true");
      vi.stubEnv("TRAVEL_DB_DRIVER", "mysql");
      vi.stubEnv("NODE_ENV", "production");
      expect(() => isExperimentalMysqlIdentityEnabled()).toThrow("requires local MySQL travel mode");
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("MYSQL_TRAVEL_URL", "");
      expect(() => isExperimentalMysqlIdentityEnabled()).toThrow("disposable local");
      vi.stubEnv("MYSQL_TRAVEL_URL", "mysql://user:pass@example.invalid/fff_app_test_0123456789abcdef0123456789abcdef");
      expect(() => isExperimentalMysqlIdentityEnabled()).toThrow("disposable local");
      vi.stubEnv("MYSQL_TRAVEL_URL", "mysql://user:pass@127.0.0.1/not_a_test_database");
      expect(() => isExperimentalMysqlIdentityEnabled()).toThrow("disposable local");
      vi.stubEnv("MYSQL_TRAVEL_URL", "mysql://user:pass@127.0.0.1/fff_app_test_0123456789abcdef0123456789abcdef");
      expect(isExperimentalMysqlIdentityEnabled()).toBe(true);
      expect(() => getDb()).toThrow("PostgreSQL application paths are unavailable");
    });
  });

  it("reports missing database configuration without attempting a connection", () => {
    vi.stubEnv("DATABASE_URL", "");
    expect(() => getDb()).toThrow("DATABASE_URL is required for database access.");
  });

  it("enforces verified PostgreSQL TLS despite connection-string overrides", () => {
    for (const suffix of ["", "?sslmode=require", "?sslmode=require&uselibpqcompat=true", "?ssl=true"]) {
      const url = requireVerifiedPostgresTls(`postgres://user:password@example.invalid/db${suffix}`);
      const client = new Client({ connectionString: url });
      const parameters = Reflect.get(client, "connectionParameters") as { ssl: unknown };
      expect(parameters.ssl).toBeTruthy();
      expect(parameters.ssl).not.toHaveProperty("rejectUnauthorized", false);
      expect(parameters.ssl).not.toHaveProperty("checkServerIdentity");
      expect(new URL(url).searchParams.get("sslmode")).toBe("verify-full");
    }
    for (const suffix of [
      "?sslmode=disable", "?sslmode=no-verify", "?sslmode=prefer",
      "?ssl=no-verify", "?ssl=0", "?sslmode=verify-full&sslmode=disable",
    ]) {
      expect(() => requireVerifiedPostgresTls(`postgres://user:password@example.invalid/db${suffix}`))
        .toThrow("must require verified TLS");
    }
    expect(() => requireVerifiedPostgresTls("not a database URL with a secret"))
      .toThrow("Production DATABASE_URL must be a PostgreSQL URL.");
    expect(() => requireVerifiedPostgresTls("postgres://user:password@example.invalid/db?host=other.invalid"))
      .toThrow("must not override its hostname");
  });

  it("rejects globally disabled TLS verification in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "postgres://user:password@example.invalid/db");
    vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", "0");
    expect(() => getDb()).toThrow("Production requires TLS certificate verification.");
  });

  it("reports missing authentication secrets clearly", () => {
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
    expect(() => getAuth()).toThrow(
      "AUTH_SECRET must be configured before authentication.",
    );
  });

  it("reports a missing authentication base URL clearly", () => {
    vi.stubEnv("AUTH_SECRET", "test-auth-secret-that-is-at-least-32-characters");
    vi.stubEnv("BETTER_AUTH_URL", "");
    expect(() => getAuth()).toThrow(
      "BETTER_AUTH_URL must be configured before authentication.",
    );
  });

  it("reports missing profile encryption configuration clearly", () => {
    vi.stubEnv("PII_ENCRYPTION_KEY", "");
    expect(() => getPiiEncryptionKey()).toThrow(
      "PII_ENCRYPTION_KEY is required for profile data.",
    );
  });
});
