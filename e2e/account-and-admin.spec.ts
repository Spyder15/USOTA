import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { expect, test } from "@playwright/test";

const memberEmail = "member@usota.test";

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} must be configured before running browser tests.`);
  }
  return value;
}

test("public site, registration, direct referral attribution, and protected member navigation", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /building the next chapter/i }),
  ).toBeVisible();
  await expect(page.getByText("No deposits are being accepted through this site.")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /what's defined—and what isn't/i }),
  ).toBeVisible();

  await page.goto("/register");
  const email = `browser-${randomUUID()}@usota.test`;
  const referredEmail = `referred-${randomUUID()}@usota.test`;
  const password = `Browser-Test-${randomUUID()}!`;
  const pool = new Pool({ connectionString: requiredEnv("DATABASE_URL") });
  const referredContext = await browser.newContext();
  const referredPage = await referredContext.newPage();
  try {
    await page.route("**/api/auth/sign-up/email", async (route) => {
      const payload: unknown = route.request().postDataJSON();
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        throw new Error("Unexpected registration request body.");
      }
      await route.continue({
        postData: JSON.stringify({ ...payload, role: "admin" }),
      });
    });
    await page.getByLabel("Full name").fill("Synthetic Browser Member");
    await page.getByLabel("Contact number").fill("+15555550199");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Account overview" })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    await expect(page.getByText("+15555550199")).toBeVisible();

    const persistedUser = await pool.query(
      'SELECT id, role, referral_code FROM "user" WHERE email = $1',
      [email],
    );
    expect(persistedUser.rows[0]?.role).toBe("user");
    const referralCode = persistedUser.rows[0]?.referral_code as string;
    expect(referralCode).toMatch(/^[A-Z0-9]{20}$/);

    await page.goto("/dashboard/referrals");
    await expect(page.getByText("No direct referrals yet")).toBeVisible();
    await expect(page.getByText(/This is activity only, not referral income/)).toBeVisible();

    await referredPage.goto(`/register?ref=${referralCode}`);
    await expect(referredPage.getByLabel("Referral code (optional)")).toHaveValue(
      referralCode,
    );
    await referredPage.getByLabel("Full name").fill("Synthetic Referred Member");
    await referredPage.getByLabel("Contact number").fill("+15555550198");
    await referredPage.getByLabel("Email address").fill(referredEmail);
    await referredPage.getByLabel("Password").fill(password);
    await referredPage.getByRole("button", { name: "Create account" }).click();
    await expect(referredPage).toHaveURL(/\/dashboard$/);
    await referredPage.goto("/dashboard/referrals");
    await expect(referredPage.getByText("Directly referred accounts")).toBeVisible();
    await expect(referredPage.getByText("No direct referrals yet")).toBeVisible();

    await page.goto("/dashboard/referrals");
    await expect(page.getByText("Synthetic Referred Member")).toBeVisible();
    await expect(page.getByText("0 ledger-recorded deposits")).toBeVisible();
    const referralRelationship = await pool.query(
      `SELECT referred_by_id FROM "user" WHERE email = $1`,
      [referredEmail],
    );
    expect(referralRelationship.rows[0]?.referred_by_id).toBe(
      persistedUser.rows[0]?.id,
    );

    await page.goto("/dashboard");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Account overview" })).toBeVisible();
    await page.goto("/dashboard/investments");
    await expect(page.getByRole("heading", { name: "Investment accounts" })).toBeVisible();
    await expect(page.getByText("No verified investment accounts")).toBeVisible();
    await page.goto("/dashboard");
    await page.setViewportSize({ width: 390, height: 844 });
    const memberNavigation = page.getByRole("navigation", {
      name: "Account navigation",
    });
    for (const label of ["Overview", "Investments", "Activity", "Referrals", "KYC"]) {
      await expect(memberNavigation.getByRole("link", { name: label })).toBeVisible();
    }

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText(email)).toBeVisible();

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/forbidden$/);
    await page.goto("/admin/ledger");
    await expect(page).toHaveURL(/\/forbidden$/);
    await page.goto("/admin/rules");
    await expect(page).toHaveURL(/\/forbidden$/);
    await page.goto("/admin/referrals");
    await expect(page).toHaveURL(/\/forbidden$/);
    await page.goto("/admin/rules/simulator");
    await expect(page).toHaveURL(/\/forbidden$/);
  } finally {
    await referredContext.close();
    await pool.query('DELETE FROM "user" WHERE email IN ($1, $2)', [
      email,
      referredEmail,
    ]);
    await pool.end();
  }
});

test("member deposit request is verified only by the admin simulation workflow", async ({
  page,
  browser,
}) => {
  const memberPassword = requiredEnv("SEED_MEMBER_PASSWORD");
  const adminPassword = requiredEnv("DEV_ADMIN_PASSWORD");
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();

  try {
    await page.goto("/login");
    await page.getByLabel("Email address").fill(memberEmail);
    await page.getByLabel("Password").fill(memberPassword);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto("/dashboard/deposits");
    await expect(
      page.getByRole("heading", { name: "Request a simulated deposit" }),
    ).toBeVisible();
    await expect(page.getByText("Live network: Not selected")).toBeVisible();
    await page
      .getByLabel("Amount for simulation (USDT label only)")
      .fill("12.34");
    await page.getByRole("button", { name: "Create simulation request" }).click();
    await expect(page.getByText(/Simulation-only request created/)).toBeVisible();
    const memberDepositRow = page
      .getByRole("table")
      .first()
      .getByRole("row")
      .nth(1);
    await expect(
      memberDepositRow.getByText("Requested", { exact: true }),
    ).toBeVisible();
    await expect(memberDepositRow.getByText("Not recorded")).toBeVisible();

    await adminPage.goto("/login");
    await adminPage.getByLabel("Email address").fill("admin@usota.test");
    await adminPage.getByLabel("Password").fill(adminPassword);
    await adminPage.getByRole("button", { name: "Sign in" }).click();
    await expect(adminPage).toHaveURL(/\/dashboard$/);
    await adminPage.goto("/admin/deposits");
    await expect(
      adminPage.getByRole("heading", { name: "Deposit verification workflow" }),
    ).toBeVisible();
    const requestCard = adminPage
      .locator(".deposit-request-card")
      .filter({ hasText: memberEmail })
      .first();
    await expect(
      requestCard.getByRole("button", { name: "Run synthetic verification" }),
    ).toBeEnabled();
    await requestCard
      .getByRole("button", { name: "Run synthetic verification" })
      .click();
    await expect(
      adminPage.getByText(/Authenticated synthetic event accepted/),
    ).toBeVisible();

    await page.reload();
    await expect(
      memberDepositRow.getByText("Verified (simulation only)", { exact: true }),
    ).toBeVisible();
    await expect(
      memberDepositRow.getByText("Ledger recorded · simulated"),
    ).toBeVisible();
    await expect(page.getByText("SIMULATION ONLY").first()).toBeVisible();
    await expect(page.getByText(/Live contract not configured/).first()).toBeVisible();
  } finally {
    await adminContext.close();
  }
});

test("admin exceptional deposit review requires a reason and writes immutable audit history", async ({
  page,
}) => {
  const pool = new Pool({ connectionString: requiredEnv("DATABASE_URL") });
  const requestId = randomUUID();
  const providerEventId = randomUUID();
  const amountBaseUnits = "87654321";
  const member = await pool.query(
    'SELECT id FROM "user" WHERE email = $1 LIMIT 1',
    [memberEmail],
  );
  const memberId = member.rows[0]?.id as string | undefined;
  if (!memberId) {
    await pool.end();
    throw new Error("Synthetic local member must be seeded before browser tests.");
  }

  try {
    await pool.query("BEGIN");
    await pool.query(
      `INSERT INTO deposit_requests
        (id, user_id, amount_base_units, simulation_decimals, asset_code, status, simulation_only)
       VALUES ($1, $2, $3, 6, 'USDT', 'REQUESTED', true)`,
      [requestId, memberId, amountBaseUnits],
    );
    await pool.query(
      `INSERT INTO deposit_request_events
        (id, deposit_request_id, event_type, from_status, to_status, actor_user_id, reason)
       VALUES ($1, $2, 'REQUEST_CREATED', NULL, 'REQUESTED', $3, $4)`,
      [randomUUID(), requestId, memberId, "Synthetic exceptional review test request."],
    );
    await pool.query(
      "UPDATE deposit_requests SET status = 'PENDING_VERIFICATION' WHERE id = $1",
      [requestId],
    );
    await pool.query(
      `INSERT INTO deposit_request_events
        (id, deposit_request_id, event_type, from_status, to_status, actor_user_id, reason)
       VALUES ($1, $2, 'SIMULATED_VERIFICATION_QUEUED', 'REQUESTED', 'PENDING_VERIFICATION', $3, $4)`,
      [randomUUID(), requestId, memberId, "Synthetic request queued for review test."],
    );
    await pool.query(
      `INSERT INTO simulated_deposit_events
        (id, deposit_request_id, provider_event_id, transaction_hash, amount_base_units,
         asset_code, token_decimals, network, token_contract, sender_address,
         receiver_address, signature, signature_verified, result, result_reason)
       VALUES ($1, $2, $3, $4, $5, 'USDT', 6, 'SIMULATION_ONLY',
         'SYNTHETIC_USDT_NO_VALUE', 'SIMULATED_SENDER', 'SIMULATED_RECEIVER',
         'invalid-test-signature', false, 'REJECTED', $6)`,
      [
        randomUUID(),
        requestId,
        providerEventId,
        `SIMULATED-${providerEventId}`,
        amountBaseUnits,
        "Synthetic signature rejected for exceptional-review test.",
      ],
    );
    await pool.query(
      "UPDATE deposit_requests SET status = 'UNDER_REVIEW' WHERE id = $1",
      [requestId],
    );
    await pool.query(
      `INSERT INTO deposit_request_events
        (id, deposit_request_id, event_type, from_status, to_status, actor_user_id, provider_event_id, reason)
       VALUES ($1, $2, 'SIMULATED_EVENT_REJECTED', 'PENDING_VERIFICATION', 'UNDER_REVIEW', $3, $4, $5)`,
      [
        randomUUID(),
        requestId,
        memberId,
        providerEventId,
        "Synthetic authenticity check failed; admin review required.",
      ],
    );
    await pool.query("COMMIT");

    await page.goto("/login");
    await page.getByLabel("Email address").fill("admin@usota.test");
    await page.getByLabel("Password").fill(requiredEnv("DEV_ADMIN_PASSWORD"));
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/admin/deposits");
    const requestCard = page
      .locator(".deposit-request-card")
      .filter({ hasText: "87.654321 USDT" });
    await expect(requestCard.getByLabel("Review decision")).toBeVisible();
    await requestCard
      .getByLabel("Review decision")
      .selectOption("REJECTED");
    const reason = "Rejected after synthetic signature review.";
    await requestCard
      .getByLabel("Required reason (minimum 10 characters)")
      .fill(reason);
    await requestCard.getByRole("button", { name: "Record review" }).click();
    await expect(
      page.getByText("Exceptional-case decision and immutable audit history recorded."),
    ).toBeVisible();

    const storedRequest = await pool.query(
      "SELECT status FROM deposit_requests WHERE id = $1",
      [requestId],
    );
    expect(storedRequest.rows[0]?.status).toBe("REJECTED");
    const audit = await pool.query(
      `SELECT metadata->>'reason' AS reason FROM audit_logs
       WHERE action = 'ADMIN_REJECTED_DEPOSIT_REQUEST'
         AND target_type = 'deposit_request' AND target_id = $1`,
      [requestId],
    );
    expect(audit.rows[0]?.reason).toBe(reason);
  } catch (error) {
    await pool.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await pool.end();
  }
});

test("admin access is role-protected and a member cannot mutate another user's financial record", async ({
  page,
  context,
  baseURL,
}) => {
  if (!baseURL) {
    throw new Error("Playwright baseURL must be configured.");
  }
  const databaseUrl = requiredEnv("DATABASE_URL");
  const adminPassword = requiredEnv("DEV_ADMIN_PASSWORD");
  const memberPassword = requiredEnv("SEED_MEMBER_PASSWORD");
  const pool = new Pool({ connectionString: databaseUrl });
  const ownerId = randomUUID();
  const depositId = randomUUID();
  const ownerEmail = `e2e-owner-${ownerId}@usota.test`;
  const transactionHash = `synthetic-e2e-${randomUUID()}`;

  try {
    await pool.query(
      `INSERT INTO "user" (id, name, email, referral_code)
       VALUES ($1, $2, $3, upper(replace($1, '-', '')))`,
      [ownerId, "Synthetic E2E Deposit Owner", ownerEmail],
    );
    await pool.query(
      `INSERT INTO deposit_records
        (id, user_id, amount_base_units, asset_code, token_decimals, transaction_hash, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')`,
      [depositId, ownerId, "1250000", "USDT", 6, transactionHash],
    );

    await page.goto("/login");
    await page.getByLabel("Email address").fill("admin@usota.test");
    await page.getByLabel("Password").fill(adminPassword);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Platform overview" })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    const adminNavigation = page.getByRole("navigation", {
      name: "Admin navigation",
    });
    for (const label of [
      "Overview",
      "Users",
      "KYC",
      "Records",
      "Ledger & audit",
      "Referral tree",
      "Business rules",
      "Rule simulator",
    ]) {
      await expect(adminNavigation.getByRole("link", { name: label })).toBeVisible();
    }
    await page.goto("/admin/ledger");
    await expect(
      page.getByRole("heading", { name: "Financial ledger & audit history" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Reconciliation" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Canonical double-entry transactions" })).toBeVisible();
    await expect(page.getByText(/disabled by FINANCIAL_LEDGER_WRITES_ENABLED/)).toBeVisible();
    await page.goto("/admin/rules");
    await expect(
      page.getByRole("heading", { name: "Business rules & approval history" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Version and approval history" })).toBeVisible();
    await expect(page.getByText(/Placement enabled:\s*No/)).toBeVisible();
    await page.goto("/admin/referrals");
    await expect(page.getByRole("heading", { name: "Referral relationships" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sponsor tree" })).toBeVisible();
    await page.goto("/admin/rules/simulator");
    await expect(page.getByRole("heading", { name: "Proposed rule scenarios" })).toBeVisible();
    await expect(page.getByText("5.000000 synthetic units")).toBeVisible();
    await expect(page.getByText("Not modeled · unspecified")).toBeVisible();

    await page.goto("/admin/records");
    const depositRow = page.getByRole("row").filter({ hasText: ownerEmail });
    await expect(depositRow.getByRole("button", { name: "Mark failed" })).toBeVisible();

    const secondPage = await context.newPage();
    const signOutResponse = await page.request.post(`${baseURL}/api/auth/sign-out`, {
      data: {},
      headers: { origin: baseURL },
    });
    expect(signOutResponse.ok()).toBe(true);

    await secondPage.goto("/login");
    await secondPage.getByLabel("Email address").fill(memberEmail);
    await secondPage.getByLabel("Password").fill(memberPassword);
    await secondPage.getByRole("button", { name: "Sign in" }).click();
    await expect(secondPage).toHaveURL(/\/dashboard$/);
    await expect(secondPage.getByText(transactionHash)).toHaveCount(0);

    await secondPage.goto("/admin/records");
    await expect(secondPage).toHaveURL(/\/forbidden$/);
    await secondPage.goto("/admin/ledger");
    await expect(secondPage).toHaveURL(/\/forbidden$/);

    const unauthorizedDocumentResponse = await secondPage.request.get(
      `${baseURL}/api/admin/kyc/documents/00000000-0000-4000-8000-000000000001`,
    );
    expect(unauthorizedDocumentResponse.status()).toBe(403);

    await depositRow.getByRole("button", { name: "Mark failed" }).click();
    await expect(page).toHaveURL(/\/forbidden$/);

    const currentRecord = await pool.query(
      "SELECT status FROM deposit_records WHERE id = $1",
      [depositId],
    );
    expect(currentRecord.rows[0]?.status).toBe("PENDING");
    const auditRows = await pool.query(
      `SELECT count(*)::int AS count FROM audit_logs
       WHERE target_type = 'deposit_record' AND target_id = $1`,
      [depositId],
    );
    expect(auditRows.rows[0]?.count).toBe(0);

    await secondPage.close();
  } finally {
    await pool.query("DELETE FROM deposit_records WHERE id = $1", [depositId]);
    await pool.query('DELETE FROM "user" WHERE id = $1', [ownerId]);
    await pool.end();
  }
});

test("member KYC request is reviewable by an admin and produces an audit event", async ({
  page,
}) => {
  const email = `kyc-e2e-${randomUUID()}@usota.test`;
  const password = `Kyc-Test-${randomUUID()}!`;
  const pool = new Pool({ connectionString: requiredEnv("DATABASE_URL") });

  try {
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Synthetic KYC Member");
    await page.getByLabel("Contact number").fill("+15555550197");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    const signupResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/auth/sign-up/email",
    );
    await page.getByRole("button", { name: "Create account" }).click();
    const signupResponse = await signupResponsePromise;
    if (!signupResponse.ok()) {
      const body: unknown = await signupResponse.json().catch(() => null);
      const code =
        typeof body === "object" &&
        body !== null &&
        "code" in body &&
        typeof body.code === "string"
          ? body.code
          : "unavailable";
      throw new Error(
        `Synthetic signup failed with HTTP ${signupResponse.status()} (${code}).`,
      );
    }
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/dashboard/kyc");
    await page.getByRole("button", { name: "Request KYC review" }).click();
    await expect(page.getByText(/review request has been recorded/i)).toBeVisible();

    const submission = await pool.query(
      `SELECT k.id
       FROM kyc_submissions k
       INNER JOIN "user" u ON u.id = k.user_id
       WHERE u.email = $1`,
      [email],
    );
    const submissionId = submission.rows[0]?.id as string;
    expect(submissionId).toBeTruthy();

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("Email address").fill("admin@usota.test");
    await page.getByLabel("Password").fill(requiredEnv("DEV_ADMIN_PASSWORD"));
    const adminSignInResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/auth/sign-in/email",
    );
    await page.getByRole("button", { name: "Sign in" }).click();
    const adminSignInResponse = await adminSignInResponsePromise;
    if (!adminSignInResponse.ok()) {
      const body: unknown = await adminSignInResponse.json().catch(() => null);
      const code =
        typeof body === "object" &&
        body !== null &&
        "code" in body &&
        typeof body.code === "string"
          ? body.code
          : "unavailable";
      throw new Error(
        `Synthetic admin sign-in failed with HTTP ${adminSignInResponse.status()} (${code}).`,
      );
    }
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/admin/kyc");
    const submissionRow = page.getByRole("row").filter({ hasText: email });
    await submissionRow.getByRole("button", { name: "Mark reviewing" }).click();
    await expect(page).toHaveURL(/\/admin\/kyc\?updated=1$/);

    const persistedReview = await pool.query(
      "SELECT status, reviewed_by FROM kyc_submissions WHERE id = $1",
      [submissionId],
    );
    expect(persistedReview.rows[0]?.status).toBe("UNDER_REVIEW");
    expect(persistedReview.rows[0]?.reviewed_by).toBeTruthy();
    const auditEvent = await pool.query(
      `SELECT count(*)::int AS count FROM audit_logs
       WHERE action = 'KYC_SUBMISSION_REVIEWED' AND target_id = $1`,
      [submissionId],
    );
    expect(auditEvent.rows[0]?.count).toBe(1);

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/dashboard/kyc");
    await expect(page.getByRole("heading", { name: "UNDER REVIEW" })).toBeVisible();
  } finally {
    await pool.query('DELETE FROM "user" WHERE email = $1', [email]);
    await pool.end();
  }
});
