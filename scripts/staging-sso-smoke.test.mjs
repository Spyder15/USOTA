import assert from "node:assert/strict";
import { test } from "node:test";
import {
  blocksOtherVercelDeployments,
  isAllowedBrowserRequest,
  isStagingUrl,
  STAGING_ORIGIN,
  validateCsp,
} from "./staging-sso-smoke.mjs";

test("accepts only the designated staging origin and route", () => {
  assert.equal(isStagingUrl(`${STAGING_ORIGIN}/login?next=client`, "/login"), true);
  assert.equal(isStagingUrl("https://usota.vercel.app/login", "/login"), false);
  assert.equal(isStagingUrl(`${STAGING_ORIGIN}.example.com/login`, "/login"), false);
  assert.equal(isStagingUrl(`${STAGING_ORIGIN}/client`, "/login"), false);
  assert.equal(blocksOtherVercelDeployments("https://usota.vercel.app/"), true);
  assert.equal(blocksOtherVercelDeployments("https://usota-spyder15s-projects.vercel.app/"), true);
  assert.equal(blocksOtherVercelDeployments(STAGING_ORIGIN), false);
  assert.equal(blocksOtherVercelDeployments("https://vercel.com/login"), false);
  assert.equal(isAllowedBrowserRequest(STAGING_ORIGIN), true);
  assert.equal(isAllowedBrowserRequest("https://vercel.com/login"), true);
  assert.equal(isAllowedBrowserRequest("https://usota.vercel.app/"), false);
  assert.equal(isAllowedBrowserRequest("https://other.example/"), false);
  assert.equal(isAllowedBrowserRequest("http://127.0.0.1/"), false);
});

test("requires a single matching CSP script nonce", () => {
  const policy = "default-src 'self'; script-src 'self' 'nonce-abc' 'strict-dynamic'";
  assert.equal(validateCsp(policy, '<script nonce="abc"></script>'), "abc");
  assert.throws(() => validateCsp(policy, '<script nonce="wrong"></script>'));
  assert.throws(() => validateCsp(policy, "<script></script>"));
  assert.throws(() => validateCsp("script-src 'nonce-a' 'nonce-b' 'strict-dynamic'", '<script nonce="a"></script>'));
  assert.throws(() => validateCsp("script-src 'nonce-a'", '<script nonce="a"></script>'));
});
