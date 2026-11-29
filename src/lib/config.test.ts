import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { getAuth } from "./auth";
import { getPiiEncryptionKey } from "./pii";

describe("required development secrets", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports missing database configuration without attempting a connection", () => {
    vi.stubEnv("DATABASE_URL", "");
    expect(() => getDb()).toThrow("DATABASE_URL is required for database access.");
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
