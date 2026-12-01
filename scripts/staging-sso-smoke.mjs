import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { pathToFileURL } from "node:url";
import { stagingDeploymentOrigin } from "./staging-release-check.mjs";

export const STAGING_ORIGIN = "https://usota-secstage-dec61491a47a-preview.vercel.app";

export function isStagingUrl(value, pathname, origin = STAGING_ORIGIN) {
  try {
    const url = new URL(value);
    return url.origin === origin && url.pathname === pathname;
  } catch {
    return false;
  }
}

export function blocksOtherVercelDeployments(value, origin = STAGING_ORIGIN) {
  try {
    const url = new URL(value);
    return url.hostname.endsWith(".vercel.app") && url.origin !== origin;
  } catch {
    return true;
  }
}

export function isAllowedBrowserRequest(value, origin = STAGING_ORIGIN) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    return url.origin === origin || url.hostname === "vercel.com" ||
      url.hostname.endsWith(".vercel.com") || url.hostname === "github.com" ||
      url.hostname === "github.githubassets.com" || url.hostname === "accounts.google.com" ||
      url.hostname.endsWith(".gstatic.com");
  } catch {
    return false;
  }
}

export function validateCsp(policy, html) {
  const scriptDirective = policy.split(";").map((part) => part.trim())
    .find((part) => /^script-src(?:\s|$)/i.test(part));
  const nonces = [...(scriptDirective ?? "").matchAll(/'nonce-([^']+)'/g)];
  if (nonces.length !== 1 || !scriptDirective.includes("'strict-dynamic'")) {
    throw new Error("Missing or ambiguous script CSP nonce.");
  }
  const scriptNonces = [...html.matchAll(/<script\b[^>]*\bnonce=["']([^"']+)["'][^>]*>/gi)]
    .map((match) => match[1]);
  if (!scriptNonces.length || scriptNonces.some((value) => value !== nonces[0][1])) {
    throw new Error("HTML script nonce does not match the CSP.");
  }
  return nonces[0][1];
}

async function navigate(page, origin, path) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await page.goto(`${origin}${path}`, {
        waitUntil: "domcontentloaded",
        timeout: 20_000,
      });
    } catch {
      if (attempt === 3) throw new Error("Staging navigation failed after three attempts.");
    }
  }
}

export async function runSsoSmoke(origin, authorize) {
  if (origin !== STAGING_ORIGIN && stagingDeploymentOrigin(new URL(origin).host) !== origin) {
    throw new Error("Invalid staging origin.");
  }
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  await context.route("**/*", (route) => (
    isAllowedBrowserRequest(route.request().url(), origin) ? route.continue() : route.abort()
  ));
  const page = await context.newPage();
  try {
    await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await authorize(context);

    for (const path of ["/", "/login"]) {
      const first = await navigate(page, origin, path);
      if (!first || first.status() !== 200 || !isStagingUrl(page.url(), path, origin)) {
        throw new Error("SSO access or staging application response was not verified.");
      }
      const firstNonce = validateCsp(
        first.headers()["content-security-policy"] ?? "",
        await first.text(),
      );
      const second = await navigate(page, origin, path);
      if (!second || second.status() !== 200 || !isStagingUrl(page.url(), path, origin)) {
        throw new Error("Second staging response was not verified.");
      }
      const secondNonce = validateCsp(
        second.headers()["content-security-policy"] ?? "",
        await second.text(),
      );
      if (firstNonce === secondNonce) throw new Error("CSP nonce did not rotate.");
      console.log(`${path}: CSP and nonce rotation passed.`);
    }

    await navigate(page, origin, "/client");
    if (!isStagingUrl(page.url(), "/login", origin)) {
      throw new Error("Anonymous client route did not redirect to staging login.");
    }
    console.log("Anonymous protected route: redirect to login passed.");
    console.log("Deployment commit and database isolation were not verified.");
    console.log("Registration, sessions, MFA, migration state, and cleanup were not tested.");
  } finally {
    await context.close();
    await browser.close();
  }
}

async function main() {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error("An interactive terminal and authorized SSO user are required.");
  }
  const prompt = createInterface({ input: stdin, output: stdout });
  try {
    await runSsoSmoke(STAGING_ORIGIN, () => prompt.question("Complete Vercel SSO in the browser, then press Enter here: "));
  } finally {
    prompt.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("Staging SSO smoke check failed; no credentials or session data were logged.");
    process.exitCode = 1;
  });
}
