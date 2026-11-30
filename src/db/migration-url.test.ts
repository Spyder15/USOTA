import { Client } from "pg";
import { afterEach, expect, it, vi } from "vitest";
import { requireSafeMigrationUrl } from "./migration-url";

afterEach(() => {
  vi.unstubAllEnvs();
});

it("allows loopback migrations without TLS", () => {
  const url = "postgresql://test:test@127.0.0.1/local";
  expect(requireSafeMigrationUrl(url)).toBe(url);
});

it("requires verified TLS for remote migration connections", () => {
  const url = "postgresql://test:test@example.invalid/db?sslmode=verify-full";
  const client = new Client({ connectionString: requireSafeMigrationUrl(url) });
  const parameters = Reflect.get(client, "connectionParameters") as { ssl: unknown };
  expect(parameters.ssl).toBeTruthy();
  expect(parameters.ssl).not.toHaveProperty("rejectUnauthorized", false);
  expect(parameters.ssl).not.toHaveProperty("checkServerIdentity");
  for (const suffix of [
    "", "?sslmode=require", "?sslmode=disable", "?sslmode=verify-full&sslmode=require",
    "?sslmode=verify-full&ssl=no-verify",
  ]) {
    expect(() => requireSafeMigrationUrl(`postgresql://test:test@example.invalid/db${suffix}`))
      .toThrow("Remote migrations require sslmode=verify-full");
  }
  vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", "0");
  expect(() => requireSafeMigrationUrl(url)).toThrow("TLS certificate verification");
});

it("rejects hostname overrides that could bypass the local-only TLS exemption", () => {
  for (const url of [
    "postgresql://test:test@localhost/db?host=example.invalid",
    "postgresql://test:test@localhost/db?%68ost=example.invalid",
    "postgresql://test:test@example.invalid/db?sslmode=verify-full&host=other.invalid",
  ]) {
    expect(() => requireSafeMigrationUrl(url)).toThrow("must not override its hostname");
  }
});
