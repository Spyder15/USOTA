import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { Pool } from "pg";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { expect, test, type Page } from "@playwright/test";

function totp(secret: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const character of secret) {
    const value = alphabet.indexOf(character);
    if (value < 0) throw new Error("Invalid authenticator secret");
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", bytes).update(counter).digest();
  const offset = hash[hash.length - 1] & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function enrollStaff(page: Page, email: string, password: string) {
  await expect(page).toHaveURL(/\/mfa\/setup$/);
  await page.getByLabel("Current password").fill(password);
  await page.getByRole("button", { name: "Begin setup" }).click();
  const secret = (await page.locator("code").first().textContent()) ?? "";
  const recoveryCode = (await page.locator("li code").first().textContent()) ?? "";
  const secondRecoveryCode = (await page.locator("li code").nth(1).textContent()) ?? "";
  expect(secret).toBeTruthy();
  expect(recoveryCode).toBeTruthy();
  expect(secondRecoveryCode).toBeTruthy();
  await page.getByLabel("Authenticator code").fill(totp(secret));
  await page.getByRole("button", { name: "Verify and sign in again" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  const pendingSession = await page.context().request.get("/api/auth/get-session");
  expect(await pendingSession.json()).toBeNull();
  await page.getByLabel("Authenticator code").fill(totp(secret));
  await page.getByRole("button", { name: "Verify code" }).click();
  await expect(page).toHaveURL(/\/operations$/);
  return { secret, recoveryCode, secondRecoveryCode };
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} must be configured before running browser tests.`);
  }
  return value;
}

function futureDate(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

test("travel enquiry lifecycle, client privacy and operations audit", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  if (!baseURL) throw new Error("Playwright baseURL must be configured.");
  await page.goto("/");
  await expect(page.getByRole("link", { name: "First Flight Fare home" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: /Travel plans, handled with care/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Where can we help you go/i })).toBeVisible();
  await expect(page.getByText(/Enquiries only — no live fares or confirmed bookings/i)).toBeVisible();
  await expect(page.getByText(/A flight API or GDS is not connected/i)).toBeVisible();

  const origins = page.getByPlaceholder("City or airport");
  await origins.nth(0).fill("JFK");
  await origins.nth(1).fill("JFK");
  const dates = page.locator('input[type="date"]');
  await dates.nth(0).fill(futureDate(30));
  await dates.nth(1).fill(futureDate(35));
  await page.getByRole("button", { name: /Request travel assistance/i }).click();
  await expect(page.getByText("Origin and destination must be different.")).toBeVisible();

  await origins.nth(1).fill("LHR");
  await page.getByLabel("From · leg 2").fill("LHR");
  await page.getByLabel("To").nth(1).fill("JFK");
  await page.getByRole("button", { name: /Request travel assistance/i }).click();
  await expect(page).toHaveURL(/\/register\?next=/);

  const email = `travel-client-${randomUUID()}@firstflightfare.test`;
  const otherEmail = `other-${randomUUID()}@firstflightfare.test`;
  const password = `Travel-Client-${randomUUID()}!`;
  const pool = new Pool({ connectionString: requiredEnv("DATABASE_URL") });
  const mysqlPool = process.env.TRAVEL_DB_DRIVER === "mysql"
    ? mysql.createPool({
        uri: requiredEnv("MYSQL_TRAVEL_URL"),
        serverPublicKey: readFileSync(requiredEnv("MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE")),
      })
    : null;
  async function travelQuery(query: string, values: unknown[]) {
    if (!mysqlPool) return pool.query(query, values);
    const [rows] = await mysqlPool.query<RowDataPacket[]>(
      query.replaceAll(/\$\d+/g, "?").replaceAll("::int", "").replaceAll("audit_logs", "travel_audit_logs"),
      values,
    );
    return { rows };
  }
  async function identityQuery(query: string, values: unknown[]) {
    if (process.env.EXPERIMENTAL_MYSQL_IDENTITY !== "true" || !mysqlPool) {
      return pool.query(query, values);
    }
    const [rows] = await mysqlPool.query<RowDataPacket[]>(
      query.replaceAll('"user"', "`user`").replaceAll(/\$\d+/g, "?"),
      values,
    );
    return { rows };
  }
  const otherClientContext = await browser.newContext();
  const otherClient = await otherClientContext.newPage();
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  const staleContext = await browser.newContext();
  const stalePage = await staleContext.newPage();
  let requestId = "";
  let reference = "";

  try {
    await page.getByLabel("Full name").fill("Synthetic Travel Client");
    await page.getByLabel("Contact number").fill("+15555550199");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/client\/requests\/new\?/, { timeout: 15_000 });
    const requestUrl = page.url();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto(`/login?next=${encodeURIComponent(new URL(requestUrl).pathname + new URL(requestUrl).search)}`);
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/client\/requests\/new\?/);
    await expect(page.getByLabel("Request type")).toHaveValue("FLIGHT_SEARCH");
    await expect(page.getByLabel("Origin").first()).toHaveValue("JFK");
    await expect(page.getByLabel("Destination").first()).toHaveValue("LHR");

    await page.getByLabel("Subject").fill("Synthetic client itinerary enquiry");
    await page.getByLabel("What would you like help with?").fill(
      "Please review this synthetic travel request for a browser test.",
    );
    await page.getByRole("button", { name: "Submit travel enquiry" }).click();
    await expect(page.getByRole("heading", { name: "Synthetic client itinerary enquiry" })).toBeVisible();
    await expect(page.getByText(/FFF-\d{6}-[A-F0-9]{8}/)).toBeVisible();
    reference =
      (await page.getByText(/FFF-\d{6}-[A-F0-9]{8}/).textContent())?.match(
        /FFF-\d{6}-[A-F0-9]{8}/,
      )?.[0] ?? "";
    const requestMatch = page.url().match(/\/client\/requests\/([0-9a-f-]{36})/i);
    requestId = requestMatch?.[1] ?? "";
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/i);
    await expect(page.getByText(/This is not a booking confirmation/)).toBeVisible();

    await otherClient.goto("/register");
    await otherClient.getByLabel("Full name").fill("Synthetic Other Client");
    await otherClient.getByLabel("Contact number").fill("+15555550198");
    await otherClient.getByLabel("Email address").fill(otherEmail);
    await otherClient.getByLabel("Password").fill(password);
    await otherClient.getByRole("button", { name: "Create account" }).click();
    await expect(otherClient).toHaveURL(/\/client$/);
    await expect(otherClient.getByText("Synthetic Other Client", { exact: true })).toBeVisible();
    await otherClient.goto(`/client/requests/${requestId}`);
    await expect(otherClient.getByRole("heading", { name: "We can’t find that page." })).toBeVisible();
    await expect(otherClient.getByText(reference, { exact: false })).toHaveCount(0);
    await expect(otherClient.getByRole("heading", { name: "Synthetic client itinerary enquiry" })).toHaveCount(0);
    await otherClient.goto("/operations");
    await expect(otherClient).toHaveURL(/\/forbidden$/);
    for (const moduleKey of ["medical-billing", "logistics", "legal-process-outsourcing", "audit-process-outsourcing"]) {
      await otherClient.goto(`/client/services/${moduleKey}`);
      await expect(otherClient.getByText("This module does not accept requests or collect case data.")).toBeVisible();
    }
    await otherClient.goto("/client/requests/new");
    await otherClient.getByLabel("Request type").selectOption("GROUP_TRAVEL");
    await otherClient.getByLabel("Subject").fill("Other synthetic request");
    await otherClient.getByLabel("What would you like help with?").fill("Another synthetic request for isolation testing.");
    await otherClient.getByRole("button", { name: "Submit travel enquiry" }).click();
    await expect(otherClient.getByRole("heading", { name: "Other synthetic request" })).toBeVisible();
    await otherClient.locator('input[name="requestId"]').first().evaluate((element, value) => {
      (element as HTMLInputElement).value = value;
    }, requestId);
    await otherClient.getByRole("textbox", { name: "Message" }).fill("An unauthorized cross-client message.");
    await otherClient.getByRole("button", { name: "Add to request" }).click();
    await expect(otherClient.getByRole("heading", { name: "We can’t find that page." })).toBeVisible();

    await stalePage.goto("/login");
    await stalePage.getByLabel("Email address").fill("admin@usota.test");
    await stalePage.getByLabel("Password").fill(requiredEnv("DEV_ADMIN_PASSWORD"));
    await stalePage.getByRole("button", { name: "Sign in" }).click();
    await expect(stalePage).toHaveURL(/\/(?:operations|mfa\/setup)$/);
    await stalePage.goto("/operations");
    await expect(stalePage).toHaveURL(/\/mfa\/setup$/);
    await adminPage.goto("/login");
    await adminPage.getByLabel("Email address").fill("admin@usota.test");
    await adminPage.getByLabel("Password").fill(requiredEnv("DEV_ADMIN_PASSWORD"));
    await adminPage.getByRole("button", { name: "Sign in" }).click();
    await expect(adminPage).toHaveURL(/\/(?:operations|mfa\/setup)$/);
    await adminPage.goto("/operations");
    const adminMfa = await enrollStaff(adminPage, "admin@usota.test", requiredEnv("DEV_ADMIN_PASSWORD"));
    await stalePage.goto("/operations");
    await expect(stalePage).toHaveURL(/\/mfa\/verify$/);
    const staleApi = await staleContext.request.get("/api/admin/kyc/documents/test");
    expect(staleApi.status()).toBe(403);
    const trustedDevice = await staleContext.request.post("/api/auth/two-factor/verify-totp", {
      data: { code: totp(adminMfa.secret), trustDevice: true },
      headers: { origin: baseURL },
    });
    expect(trustedDevice.status()).toBe(400);
    for (let attempt = 0; attempt < 6; attempt++) {
      const response = await staleContext.request.post("/api/auth/two-factor/verify-totp", {
        data: { code: "not-a-valid-code" },
        headers: { origin: baseURL },
      });
      expect(response.status()).toBe(attempt >= 4 ? 429 : 401);
    }
    for (const endpoint of ["disable", "get-totp-uri", "generate-backup-codes"]) {
      const blocked = await adminContext.request.post(`/api/auth/two-factor/${endpoint}`, {
        data: { password: requiredEnv("DEV_ADMIN_PASSWORD") },
        headers: { origin: baseURL },
      });
      expect(blocked.status(), endpoint).toBe(403);
    }

    const competingContexts = await Promise.all([browser.newContext(), browser.newContext()]);
    try {
      for (const context of competingContexts) {
        const login = await context.request.post(`${baseURL}/api/auth/sign-in/email`, {
          data: { email: "admin@usota.test", password: requiredEnv("DEV_ADMIN_PASSWORD") },
          headers: { origin: baseURL },
        });
        expect(login.status()).toBe(200);
        expect((await login.json()).twoFactorRedirect).toBe(true);
      }
      const attempts = await Promise.all(competingContexts.map((context) =>
        context.request.post(`${baseURL}/api/auth/two-factor/verify-backup-code`, {
          data: { code: adminMfa.secondRecoveryCode },
          headers: { origin: baseURL },
        }),
      ));
      expect(attempts.filter((response) => response.ok())).toHaveLength(1);
      expect(attempts.filter((response) => !response.ok())).toHaveLength(1);
      const sessions = await Promise.all(competingContexts.map(async (context) => {
        const response = await context.request.get(`${baseURL}/api/auth/get-session`);
        return response.json();
      }));
      expect(sessions.filter(Boolean)).toHaveLength(1);
      const recoveryAuditQuery = "SELECT count(*)::int AS count FROM audit_logs WHERE action = $1";
      const recoveryAudit = process.env.EXPERIMENTAL_MYSQL_IDENTITY === "true"
        ? await travelQuery(recoveryAuditQuery, ["MFA_RECOVERY_CODE_USED"])
        : await pool.query(recoveryAuditQuery, ["MFA_RECOVERY_CODE_USED"]);
      expect(recoveryAudit.rows[0].count).toBe(1);
    } finally {
      await Promise.all(competingContexts.map((context) => context.close()));
    }
    await adminPage.getByRole("button", { name: "Sign out" }).click();
    await adminPage.getByLabel("Email address").fill("admin@usota.test");
    await adminPage.getByLabel("Password").fill(requiredEnv("DEV_ADMIN_PASSWORD"));
    await adminPage.getByRole("button", { name: "Sign in" }).click();
    await adminPage.getByLabel("Use a one-time recovery code").check();
    await adminPage.getByLabel("Recovery code", { exact: true }).fill(adminMfa.recoveryCode);
    await adminPage.getByRole("button", { name: "Verify code" }).click();
    await expect(adminPage).toHaveURL(/\/operations$/);
    await adminPage.getByRole("button", { name: "Sign out" }).click();
    await adminPage.getByLabel("Email address").fill("admin@usota.test");
    await adminPage.getByLabel("Password").fill(requiredEnv("DEV_ADMIN_PASSWORD"));
    await adminPage.getByRole("button", { name: "Sign in" }).click();
    await adminPage.getByLabel("Use a one-time recovery code").check();
    await adminPage.getByLabel("Recovery code", { exact: true }).fill(adminMfa.recoveryCode);
    await adminPage.getByRole("button", { name: "Verify code" }).click();
    await expect(adminPage.getByText(/code could not be verified/i)).toBeVisible();
    await adminPage.getByLabel("Use a one-time recovery code").uncheck();
    await adminPage.getByLabel("Authenticator code").fill(totp(adminMfa.secret));
    await adminPage.getByRole("button", { name: "Verify code" }).click();
    await expect(adminPage).toHaveURL(/\/operations$/);
    await adminPage.setViewportSize({ width: 390, height: 844 });
    const operationsNav = adminPage.getByRole("navigation", {
      name: "Operations navigation",
    });
    for (const label of ["Overview", "Requests", "Travel service", "Staff access"]) {
      await expect(operationsNav.getByRole("link", { name: label })).toBeVisible();
    }

    await adminPage.goto("/operations/requests");
    const requestRow = adminPage.getByRole("row").filter({ hasText: reference });
    await expect(requestRow).toBeVisible();
    await requestRow.getByRole("link", { name: "Review" }).click();
    await expect(adminPage.getByRole("heading", { name: "Synthetic client itinerary enquiry" }))
      .toBeVisible({ timeout: 15_000 });
    const adminId = (await identityQuery('SELECT id FROM "user" WHERE email = $1', ["admin@usota.test"])).rows[0].id;
    await adminPage.getByLabel("Assigned operator").selectOption(adminId);
    await adminPage.getByLabel("Status").selectOption("UNDER_REVIEW");
    await adminPage.getByLabel(/Client-visible update/).fill(
      "A travel operator is reviewing your enquiry.",
    );
    let csrfStatus = 0;
    await adminPage.route("**/operations/requests/**", async (route) => {
      if (route.request().method() === "POST") {
        const headers: Record<string, string> = { ...route.request().headers(), origin: "https://untrusted.invalid" };
        delete headers["content-length"];
        delete headers["host"];
        const response = await adminContext.request.post(route.request().url(), {
          headers,
          data: route.request().postDataBuffer() ?? undefined,
          maxRedirects: 0,
        });
        csrfStatus = response.status();
        await route.abort();
      } else {
        await route.continue();
      }
    });
    await adminPage.getByRole("button", { name: "Save case update" }).click();
    await expect.poll(() => csrfStatus).toBeGreaterThanOrEqual(400);
    await adminPage.unroute("**/operations/requests/**");
    const beforeUpdate = await travelQuery("SELECT status, assigned_to_id FROM service_requests WHERE id = $1", [requestId]);
    expect(beforeUpdate.rows[0]).toEqual({ status: "SUBMITTED", assigned_to_id: null });
    await adminPage.goto(`/operations/requests/${requestId}`);
    await adminPage.getByLabel("Assigned operator").selectOption(adminId);
    await adminPage.getByLabel("Status").selectOption("UNDER_REVIEW");
    await adminPage.getByLabel(/Client-visible update/).fill("A travel operator is reviewing your enquiry.");
    await adminPage.getByRole("button", { name: "Save case update" }).click();
    await expect(adminPage.getByText(/Request update saved and recorded/)).toBeVisible();
    await adminPage.getByLabel("Status").evaluate((element) => {
      const select = element as HTMLSelectElement;
      select.add(new Option("Invalid transition", "SUBMITTED"));
      select.value = "SUBMITTED";
    });
    await adminPage.getByLabel(/Client-visible update/).fill("An invalid status transition attempt.");
    await adminPage.getByRole("button", { name: "Save case update" }).click();
    await expect(adminPage.getByText(/Update blocked/)).toBeVisible();
    await expect(adminPage.getByLabel("Status")).toHaveValue("UNDER_REVIEW");
    await adminPage.getByLabel(/Client-visible update/).fill("A second update without a status change.");
    await adminPage.getByRole("button", { name: "Save case update" }).click();
    await expect(adminPage.getByText("A second update without a status change.", { exact: true }).first()).toBeVisible();

    const internalNote = "Synthetic internal note for a browser test.";
    await adminPage.getByLabel("Internal note").fill(internalNote);
    await adminPage.getByRole("button", { name: "Save internal note" }).click();
    await expect(adminPage.getByText(/Internal note saved/)).toBeVisible();
    await expect(
      adminPage.getByText(internalNote, { exact: true }).first(),
    ).toBeVisible();

    await page.reload();
    await expect(page.getByText("UNDER REVIEW", { exact: true })).toBeVisible();
    await expect(
      page.getByText("A travel operator is reviewing your enquiry.", {
        exact: true,
      }).first(),
    ).toBeVisible();
    await expect(page.getByText(internalNote)).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Messages and updates" }).getByText("A second update without a status change.", { exact: true })).toBeVisible();
    await page.getByRole("textbox", { name: "Message" }).fill(
      "Synthetic client follow-up message for the browser test.",
    );
    await page.getByRole("button", { name: "Add to request" }).click();
    await expect(page.getByText("Your message was added to the request.")).toBeVisible();

    const stored = await travelQuery(
      `SELECT sr.status,
              count(DISTINCT sre.id)::int AS events,
              count(DISTINCT al.id)::int AS audit_events
       FROM service_requests sr
       LEFT JOIN service_request_events sre ON sre.service_request_id = sr.id
       LEFT JOIN audit_logs al ON al.target_type = 'service_request' AND al.target_id = sr.id
       WHERE sr.id = $1
       GROUP BY sr.id`,
      [requestId],
    );
    expect(stored.rows[0]?.status).toBe("UNDER_REVIEW");
    expect(stored.rows[0]?.events).toBeGreaterThanOrEqual(4);
    expect(stored.rows[0]?.audit_events).toBeGreaterThanOrEqual(1);
    const unauthorized = await travelQuery(
      "SELECT count(*)::int AS count FROM service_request_events WHERE service_request_id = $1 AND message = $2",
      [requestId, "An unauthorized cross-client message."],
    );
    expect(unauthorized.rows[0].count).toBe(0);

    await adminPage.goto("/operations/staff");
    const staffRow = adminPage.locator("form").filter({ hasText: otherEmail });
    await staffRow.getByLabel("Role").selectOption("operations");
    await staffRow.getByLabel("Reason").fill("Synthetic browser test operations role.");
    await staffRow.getByRole("button", { name: "Save role" }).click();
    await expect(adminPage.getByText("Staff access updated.")).toBeVisible();
    await otherClient.goto("/client");
    await expect(otherClient).toHaveURL(/\/login$/);
    await otherClient.goto("/login");
    await otherClient.getByLabel("Email address").fill(otherEmail);
    await otherClient.getByLabel("Password").fill(password);
    await otherClient.getByRole("button", { name: "Sign in" }).click();
    await enrollStaff(otherClient, otherEmail, password);
    await otherClient.goto("/operations/staff");
    await expect(otherClient).toHaveURL(/\/forbidden$/);
    await otherClient.goto(`/operations/requests/${requestId}`);
    const operatorId = (await identityQuery('SELECT id FROM "user" WHERE email = $1', [otherEmail])).rows[0].id;
    await otherClient.getByLabel(/Client-visible update/).fill("Attempted unauthorized reassignment.");
    await otherClient.locator('input[name="assignedToId"]').evaluate((element, value) => {
      (element as HTMLInputElement).value = value;
    }, operatorId);
    await otherClient.getByRole("button", { name: "Save case update" }).click();
    await expect(otherClient.getByText(/Update blocked/)).toBeVisible();
    const assignment = await travelQuery("SELECT assigned_to_id FROM service_requests WHERE id = $1", [requestId]);
    expect(assignment.rows[0].assigned_to_id).toBe(adminId);

    await adminPage.goto(`/operations/requests/${requestId}`);
    await adminPage.getByLabel("Assigned operator").selectOption(operatorId);
    await adminPage.getByLabel(/Client-visible update/).fill("Your request has been assigned to an operator.");
    await adminPage.getByRole("button", { name: "Save case update" }).click();
    await expect(adminPage.getByText(/Request update saved and recorded/)).toBeVisible();
    await otherClient.goto(`/operations/requests/${requestId}`);
    await otherClient.getByLabel("Status").selectOption("IN_PROGRESS");
    await otherClient.getByLabel(/Client-visible update/).fill("Your enquiry is now in progress.");
    await otherClient.getByRole("button", { name: "Save case update" }).click();
    await expect(otherClient.getByText(/Request update saved and recorded/)).toBeVisible();
    await otherClient.getByLabel("Status").selectOption("COMPLETED");
    await otherClient.getByLabel(/Client-visible update/).fill("The enquiry review has been completed.");
    await otherClient.getByRole("button", { name: "Save case update" }).click();
    await expect(otherClient.getByText(/Update blocked/)).toBeVisible();
    await otherClient.getByLabel("Status").selectOption("COMPLETED");
    await otherClient.getByLabel(/Client-visible update/).fill("The enquiry review has been completed.");
    await otherClient.getByLabel(/Outcome summary/).fill("Synthetic case outcome: no booking was made.");
    await otherClient.getByRole("button", { name: "Save case update" }).click();
    await expect(otherClient.getByText(/Request update saved and recorded/)).toBeVisible();
    await page.reload();
    await expect(page.getByText("COMPLETED", { exact: true })).toBeVisible();
    await expect(page.getByText("Synthetic case outcome: no booking was made.")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
    for (const width of [390, 1280]) {
      for (const [browserPage, paths] of [
        [page, ["/client", "/client/requests", "/client/profile", "/client/services", `/client/requests/${requestId}`]],
        [adminPage, ["/operations", "/operations/requests", "/operations/clients", "/operations/staff", `/operations/requests/${requestId}`]],
      ] as const) {
        await browserPage.setViewportSize({ width, height: 900 });
        for (const path of paths) {
          await browserPage.goto(path);
          await expect(browserPage.locator("main:not([aria-busy])"), path).toBeVisible();
          expect(await browserPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${path} at ${width}px`).toBe(true);
        }
      }
    }
    for (const moduleKey of ["medical-billing", "logistics", "legal-process-outsourcing", "audit-process-outsourcing"]) {
      await adminPage.goto(`/operations/modules/${moduleKey}`);
      await expect(adminPage.getByText("This module does not collect case data, accept requests or offer operational services.")).toBeVisible();
    }
    if (process.env.EXPERIMENTAL_MYSQL_IDENTITY !== "true") {
      const clientId = (await identityQuery('SELECT id FROM "user" WHERE email = $1', [email])).rows[0].id;
      await pool.query('UPDATE "user" SET account_status = $1 WHERE id = $2', ["SUSPENDED", clientId]);
      await page.goto("/client");
      await expect(page).toHaveURL(/\/account-suspended$/);
      await pool.query('DELETE FROM "session" WHERE "userId" = $1', [clientId]);
      const denied = await page.context().request.post("/api/auth/sign-in/email", {
        headers: { origin: baseURL },
        data: { email, password },
      });
      expect(denied.status()).toBe(403);
      const sessionCount = await identityQuery('SELECT count(*)::int AS count FROM "session" WHERE "userId" = $1', [clientId]);
      expect(sessionCount.rows[0].count).toBe(0);
    }
  } finally {
    await staleContext.close();
    await adminContext.close();
    await otherClientContext.close();
    await mysqlPool?.end();
    await pool.end();
  }
});

test("public navigation, mobile menu and cross-origin auth protection", async ({ page, request }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/", "/travel", "/corporate", "/about", "/contact", "/support", "/privacy", "/terms", "/login", "/register"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await expect(page.locator("main"), path).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${path} at ${width}px`).toBe(true);
    }
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await page.route("**/", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({
      response,
      body: html.replace("</body>", "<script>window.__cspInlineExecuted = true</script></body>"),
    });
  });
  const home = await page.goto("/");
  const headers = home?.headers() ?? {};
  const policy = headers["content-security-policy"] ?? "";
  expect(policy).toContain("'nonce-");
  expect(policy).toContain("'strict-dynamic'");
  expect(policy).toContain("object-src 'none'");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["cache-control"]).toContain("no-store");
  expect(await page.evaluate(() => "__cspInlineExecuted" in window)).toBe(false);
  await page.unroute("**/");
  const nextHome = await page.goto("/");
  expect(nextHome?.headers()["content-security-policy"]).not.toBe(policy);
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await expect(page.getByRole("navigation", { name: "Mobile navigation" })).toBeVisible();
  await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "Travel Services" }).click();
  await expect(page).toHaveURL(/\/travel$/);

  const response = await request.post("/api/auth/sign-in/email", {
    headers: { origin: "https://untrusted.invalid" },
    data: { email: "synthetic@example.test", password: "invalid-password" },
  });
  expect(response.status()).toBe(403);
});

test("multi-city enquiry survives login and rejects invalid server input", async ({ page }) => {
  const email = `multi-city-${randomUUID()}@firstflightfare.test`;
  const password = `Travel-Client-${randomUUID()}!`;
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Synthetic Multi City Client");
  await page.getByLabel("Contact number").fill("+15555550197");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/client$/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await page.getByRole("button", { name: "Multi-city" }).click();
  await page.getByRole("button", { name: /Add another flight/ }).click();
  const airports = page.getByPlaceholder("City or airport");
  for (const [index, airport] of ["JFK", "LHR", "LHR", "CDG", "CDG", "JFK"].entries()) {
    await airports.nth(index).fill(airport);
  }
  for (let index = 0; index < 3; index++) {
    await page.locator('input[type="date"]').nth(index).fill(futureDate(30 + index));
  }
  await page.getByRole("button", { name: /Request travel assistance/i }).click();
  await expect(page).toHaveURL(/\/register\?next=/);
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Origin")).toHaveCount(3);
  await expect(page.getByLabel("Origin").nth(2)).toHaveValue("CDG");
  await expect(page.getByLabel("Destination").nth(2)).toHaveValue("JFK");
  await page.getByLabel("Trip type").selectOption("ONE_WAY");
  await page.getByLabel("Trip type").selectOption("MULTI_CITY");
  await expect(page.getByLabel("Origin")).toHaveCount(3);
  await page.getByLabel("Subject").fill("Synthetic invalid itinerary");
  await page.getByLabel("What would you like help with?").fill("Please review this synthetic multi-city itinerary.");
  await page.locator('input[name="legsJson"]').evaluate((element) => {
    (element as HTMLInputElement).value = "[]";
  });

  await page.getByRole("button", { name: "Submit travel enquiry" }).click();
  await expect(page.getByText("Please review the request details and complete the required fields.")).toBeVisible();
});

test("hybrid identity reconciliation detects missing request owners", async () => {
  test.skip(
    process.env.TRAVEL_DB_DRIVER !== "mysql" || process.env.EXPERIMENTAL_MYSQL_IDENTITY === "true",
    "Only applicable to the local hybrid backend.",
  );
  const pool = mysql.createPool({
    uri: requiredEnv("MYSQL_TRAVEL_URL"),
    serverPublicKey: readFileSync(requiredEnv("MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE")),
  });
  const id = randomUUID();
  const runCheck = () => spawnSync(
    "node_modules/.bin/tsx",
    ["scripts/check-hybrid-identities.ts"],
    { encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "--conditions=react-server" } },
  );
  try {
    expect(runCheck().status).toBe(0);
    await pool.execute(
      "INSERT INTO service_requests (id, reference, user_id, service_type, subject) VALUES (?, ?, ?, ?, ?)",
      [id, `TEST-${id}`, `missing-${id}`, "GROUP_TRAVEL", "Synthetic orphan test"],
    );
    const result = runCheck();
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout).missingOwners).toBe(1);
  } finally {
    await pool.execute("DELETE FROM service_requests WHERE id = ?", [id]);
    await pool.end();
  }
});
