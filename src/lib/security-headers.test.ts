import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { proxy } from "../../proxy";

afterEach(() => {
  vi.unstubAllEnvs();
});

it("generates a fresh production CSP nonce and ignores a supplied nonce", () => {
  vi.stubEnv("NODE_ENV", "production");
  const request = new NextRequest("https://example.invalid/", {
    headers: { "x-nonce": "attacker-controlled" },
  });
  const first = proxy(request);
  const second = proxy(request);
  const policy = first.headers.get("content-security-policy") ?? "";
  const nonce = first.headers.get("x-middleware-request-x-nonce");

  expect(nonce).toBeTruthy();
  expect(nonce).not.toBe("attacker-controlled");
  expect(policy).toContain(`'nonce-${nonce}'`);
  expect(policy).toContain("'strict-dynamic'");
  expect(policy).not.toContain("'unsafe-eval'");
  expect(policy).toContain("upgrade-insecure-requests");
  expect(first.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
  expect(first.headers.get("cache-control")).toContain("no-store");
  expect(second.headers.get("content-security-policy")).not.toBe(policy);
});
