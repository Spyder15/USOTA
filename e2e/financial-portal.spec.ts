import { createHmac, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";

test.skip(process.env.USOTA_FINANCIAL_PORTAL_ENABLED !== "true", "Financial portal is disabled.");

async function register(page: Page, name: string, destination: "client" | "dashboard" = "client") {
  const email = `member-${randomUUID()}@example.invalid`;
  const password = `Synthetic-${randomUUID()}!`;
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Contact number").fill("+15555550199");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(new RegExp(`/${destination}$`));
  return { email, password };
}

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

async function seedSyntheticContribution(pool: Pool, userId: string, amount: string, createdAt: string) {
  const client = await pool.connect();
  const depositId = randomUUID();
  const transactionId = randomUUID();
  const investmentId = randomUUID();
  const assetId = randomUUID();
  const liabilityId = randomUUID();
  const token = ["USDT", 6, "synthetic-network", "synthetic-token"];
  try {
    await client.query("BEGIN");
    await client.query(`INSERT INTO deposit_records
      (id, user_id, amount_base_units, asset_code, token_decimals, network, token_contract,
       transaction_hash, sender_address, receiver_address, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'synthetic-sender','synthetic-receiver','CONFIRMED')`,
    [depositId, userId, amount, ...token, `synthetic-${depositId}`]);
    await client.query(`INSERT INTO ledger_transactions
      (id, event_type, idempotency_key, source_type, source_id, reason, created_by, verified_by, verified_at, created_at)
      VALUES ($1,'VERIFIED_DEPOSIT',$2,'deposit_record',$3,'Synthetic browser fixture',$4,$4,$5,$5)`,
    [transactionId, `synthetic-${transactionId}`, depositId, userId, createdAt]);
    await client.query(`INSERT INTO ledger_accounts
      (id, code, label, account_type, owner_user_id, asset_code, token_decimals, network, token_contract)
      VALUES ($1,$1,'Synthetic custody','ASSET',NULL,$4,$5,$6,$7),
             ($2,$2,'Synthetic principal','LIABILITY',$3,$4,$5,$6,$7)`,
    [assetId, liabilityId, userId, ...token]);
    await client.query(`INSERT INTO ledger_postings
      (id, transaction_id, account_id, direction, amount_base_units, asset_code, token_decimals, network, token_contract)
      VALUES ($1,$3,$4,'DEBIT',$6,$7,$8,$9,$10),($2,$3,$5,'CREDIT',$6,$7,$8,$9,$10)`,
    [randomUUID(), randomUUID(), transactionId, assetId, liabilityId, amount, ...token]);
    await client.query(`INSERT INTO investment_accounts
      (id, user_id, phase, principal_base_units, source_transaction_id, asset_code, token_decimals, network, token_contract)
      VALUES ($1,$2,'FOUNDING',$3,$4,$5,$6,$7,$8)`,
    [investmentId, userId, amount, transactionId, ...token]);
    await client.query(`INSERT INTO investment_account_events
      (id, investment_account_id, action, status, actor_user_id, reason)
      VALUES ($1,$2,'CREATED','PENDING_RULES',$3,'Synthetic account creation')`,
    [randomUUID(), investmentId, userId]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function financialSnapshot(pool: Pool) {
  const result = await pool.query(`SELECT
    (SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id), '[]'::jsonb) FROM ledger_transactions t) AS transactions,
    (SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id), '[]'::jsonb) FROM ledger_postings p) AS postings,
    (SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.id), '[]'::jsonb) FROM financial_ledger_entries e) AS earnings,
    (SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY i.id), '[]'::jsonb) FROM investment_accounts i) AS investments`);
  return result.rows[0];
}

test("members can use the USOTA portal, refer a signup, and request KYC without admin access", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.goto("/register");
  const sponsorCredentials = await register(page, "Synthetic Sponsor");
  await page.getByRole("link", { name: "USOTA account" }).click();
  await expect(page.getByRole("heading", { name: "Account overview" })).toBeVisible();
  await page.getByRole("link", { name: "Referrals" }).click();
  const referralUrl = await page.getByRole("link", { name: /\/register\?ref=/ }).getAttribute("href");
  expect(referralUrl).toBeTruthy();

  const context = await browser.newContext();
  try {
    const referred = await context.newPage();
    await referred.goto(referralUrl!);
    await expect(referred.getByText(/Registration does not confirm membership/)).toBeVisible();
    await register(referred, "Synthetic Referred Member", "dashboard");
    await referred.goto("/admin");
    await expect(referred).toHaveURL(/\/forbidden$/);
    await referred.goto("/admin/monthly-roi");
    await expect(referred).toHaveURL(/\/forbidden$/);
    await referred.goto("/dashboard/kyc");
    await referred.getByRole("button", { name: "Request KYC review" }).click();
    await expect(referred.getByText("Your KYC review request has been recorded. No identity document was collected.")).toBeVisible();
    await expect(referred.getByRole("button", { name: "Request KYC review" })).toHaveCount(0);
    await referred.getByRole("link", { name: "Founding" }).click();
    await referred.getByRole("button", { name: "Request consideration" }).click();
    await expect(referred.getByRole("heading", { name: "Requested", exact: true })).toBeVisible();
    await referred.getByRole("button", { name: "Withdraw application" }).click();
    await expect(referred.getByRole("heading", { name: "Withdrawn", exact: true })).toBeVisible();
    await referred.getByRole("link", { name: "Binary team" }).click();
    await expect(referred.getByText("No recorded placements below your account")).toBeVisible();
    await referred.goto("/dashboard/team?cursor=invalid&direction=previous");
    await expect(referred.getByText("No placements on this page")).toBeVisible();
    await referred.goto("/dashboard/investments");
    await referred.getByLabel("Requested amount (USDT)").fill("750.25");
    await referred.getByRole("button", { name: "Record request" }).click();
    await expect(referred.getByText("Request recorded; eligibility is not yet determined.")).toBeVisible();
    await expect(referred.getByText("750.25 USDT")).toBeVisible();
    await referred.reload();
    await expect(referred.getByText("750.25 USDT")).toBeVisible();
    await referred.getByRole("button", { name: "Withdraw request" }).click();
    await expect(referred.getByText("Request withdrawn. No payment or contribution was created.")).toBeVisible();
    await referred.reload();
    await expect(referred.getByText("Withdrawn", { exact: true })).toBeVisible();
    await expect(referred.getByRole("button", { name: "Withdraw request" })).toHaveCount(0);
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    try {
      const sponsorId = (await pool.query(`SELECT id FROM "user" WHERE email = $1`, [sponsorCredentials.email])).rows[0].id as string;
      await pool.query(`INSERT INTO "user" (id, name, email, referral_code, referred_by_id, "createdAt")
        SELECT gen_random_uuid()::text, 'Synthetic Pagination Referral',
          gen_random_uuid()::text || '@example.invalid',
          replace(gen_random_uuid()::text, '-', ''), $1, '2099-01-01T00:00:00Z'
        FROM generate_series(1, 100)`, [sponsorId]);
      await page.goto("/dashboard/referrals");
      await page.getByRole("navigation", { name: "Direct referrals pages" }).getByRole("link", { name: "Older records" }).click();
      await expect(page.getByText("Synthetic Referred Member")).toBeVisible();
    } finally {
      await pool.end();
    }
    await page.reload();
    await expect(page.getByText("Synthetic Referred Member")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("an MFA-enrolled admin can paginate sponsor relationships", async ({ page }) => {
  test.setTimeout(60_000);
  const databaseUrl = process.env.USOTA_ISOLATED_FOUNDING_TEST_URL;
  test.skip(!databaseUrl || databaseUrl !== process.env.DATABASE_URL,
    "Requires the explicitly isolated disposable PostgreSQL test database.");
  const pool = new Pool({ connectionString: databaseUrl });
  await page.goto("/register");
  const credentials = await register(page, "Synthetic Sponsor Review Admin");
  try {
    const adminId = (await pool.query(`SELECT id FROM "user" WHERE email = $1`, [credentials.email])).rows[0].id as string;
    const promoted = await pool.query(`UPDATE "user" SET role = 'admin' WHERE id = $1 AND role = 'user'`, [adminId]);
    expect(promoted.rowCount).toBe(1);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("Email address").fill(credentials.email);
    await page.getByLabel("Password").fill(credentials.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/(?:operations|mfa\/setup)$/);
    await page.goto("/operations");
    await expect(page).toHaveURL(/\/mfa\/setup$/);
    await page.getByLabel("Current password").fill(credentials.password);
    await page.getByRole("button", { name: "Begin setup" }).click();
    const secret = (await page.locator("code").first().textContent()) ?? "";
    expect(secret).toBeTruthy();
    await page.getByLabel("Authenticator code").fill(totp(secret));
    await page.getByRole("button", { name: "Verify and sign in again" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("Email address").fill(credentials.email);
    await page.getByLabel("Password").fill(credentials.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByLabel("Authenticator code").fill(totp(secret));
    await page.getByRole("button", { name: "Verify code" }).click();
    await expect(page).toHaveURL(/\/operations$/);

    await pool.query(`INSERT INTO "user" (id, name, email, referral_code, referred_by_id, "createdAt")
      SELECT gen_random_uuid()::text, 'Synthetic sponsor pagination member',
        gen_random_uuid()::text || '@example.invalid',
        replace(gen_random_uuid()::text, '-', ''), $1, '2099-01-01T00:00:00Z'
      FROM generate_series(1, 105)`, [adminId]);
    await page.goto("/admin/referrals");
    await expect(page.getByRole("heading", { name: "Sponsor tree" })).toBeVisible();
    const nextPage = await page.getByRole("navigation", { name: "Sponsor relationships pages" })
      .getByRole("link", { name: "Older records" }).getAttribute("href");
    expect(nextPage).toContain("relationshipsCursor=");
    await page.goto(nextPage!);
    await expect(page).toHaveURL(/relationshipsCursor=/);
    await expect(page.getByRole("row").filter({ hasText: "Synthetic sponsor pagination member" }).first()).toBeVisible();
  } finally {
    await pool.end();
  }
});

test("an MFA-enrolled admin can finalize monthly input without financial posting", async ({ page }) => {
  test.setTimeout(60_000);
  const databaseUrl = process.env.USOTA_ISOLATED_FOUNDING_TEST_URL;
  test.skip(!databaseUrl || databaseUrl !== process.env.DATABASE_URL,
    "Requires the explicitly isolated disposable PostgreSQL test database.");
  const pool = new Pool({ connectionString: databaseUrl });
  await page.goto("/register");
  const credentials = await register(page, "Synthetic Monthly Review Admin");
  try {
    const adminId = (await pool.query(`SELECT id FROM "user" WHERE email = $1`, [credentials.email])).rows[0].id as string;
    const promoted = await pool.query(`UPDATE "user" SET role = 'admin' WHERE id = $1 AND role = 'user'`, [adminId]);
    expect(promoted.rowCount).toBe(1);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("Email address").fill(credentials.email);
    await page.getByLabel("Password").fill(credentials.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/(?:operations|mfa\/setup)$/);
    await page.goto("/operations");
    await expect(page).toHaveURL(/\/mfa\/setup$/);
    await page.getByLabel("Current password").fill(credentials.password);
    await page.getByRole("button", { name: "Begin setup" }).click();
    const secret = (await page.locator("code").first().textContent()) ?? "";
    expect(secret).toBeTruthy();
    await page.getByLabel("Authenticator code").fill(totp(secret));
    await page.getByRole("button", { name: "Verify and sign in again" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("Email address").fill(credentials.email);
    await page.getByLabel("Password").fill(credentials.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByLabel("Authenticator code").fill(totp(secret));
    await page.getByRole("button", { name: "Verify code" }).click();
    await expect(page).toHaveURL(/\/operations$/);

    const period = "2098-04";
    const before = await financialSnapshot(pool);
    await page.goto("/admin/monthly-roi");
    await page.getByLabel("Reporting month").fill(period);
    await page.getByLabel("Performance input").fill("1.25");
    await page.getByLabel("Source or reason").fill("Synthetic monthly business performance input");
    await page.getByRole("button", { name: "Save draft and preview" }).click();
    await expect(page.getByRole("heading", { name: `Preview · ${period}` })).toBeVisible();
    await expect(page.getByText("No posted contributions recorded in this period")).toBeVisible();
    await expect(page.getByText("Entered input:")).toContainText("1.25 %");
    await page.getByLabel("Reporting month").fill(period);
    await page.getByLabel("Performance input").first().fill("2.5");
    await page.getByLabel("Source or reason").fill("Synthetic duplicate period attempt");
    await page.getByRole("button", { name: "Save draft and preview" }).click();
    await expect(page.getByText("A record for this period already exists; review it below.")).toBeVisible();
    await expect(page.getByText("Entered input:")).toContainText("1.25 %");
    await page.getByLabel("Finalization reason").fill("Synthetic monthly input finalization");
    await page.getByRole("button", { name: "Finalize input only" }).click();
    await expect(page.getByText("FINALIZED", { exact: true })).toBeVisible();
    const closing = await pool.query(`SELECT c.id, c.created_by,
      (SELECT count(*)::int FROM monthly_roi_events e WHERE e.closing_id = c.id) AS event_count
      FROM monthly_roi_closings c WHERE c.period = $1`, [period]);
    expect(closing.rows).toHaveLength(1);
    expect(closing.rows[0]).toMatchObject({ created_by: adminId, event_count: 1 });
    expect(await financialSnapshot(pool)).toEqual(before);
  } finally {
    await pool.end();
  }
});

test("an MFA-enrolled admin can review onboarding and monthly inputs without approving finances", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const databaseUrl = process.env.USOTA_ISOLATED_FOUNDING_TEST_URL;
  test.skip(!databaseUrl || databaseUrl !== process.env.DATABASE_URL, "Requires the explicitly isolated disposable PostgreSQL test database.");
  test.skip(process.env.KYC_PASSPORT_COLLECTION_ENABLED !== "true" ||
    process.env.KYC_PRIVACY_APPROVED !== "true" || process.env.KYC_COMPLIANCE_APPROVED !== "true" ||
    !process.env.KYC_IDENTITY_ENCRYPTION_KEY, "Requires explicitly enabled synthetic KYC identity collection.");
  const url = new URL(databaseUrl!);
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname) ||
      url.pathname !== "/usota_founding_test" || url.searchParams.has("host")) {
    throw new Error("Admin browser test requires the disposable loopback usota_founding_test database.");
  }
  await page.goto("/register");
  const memberCredentials = await register(page, "Synthetic Request Owner");
  await page.goto("/dashboard/kyc");
  await expect(page.getByRole("heading", { name: /Action required/ })).toBeVisible();
  await page.getByLabel("Full name").fill("Synthetic Identity");
  await page.getByLabel("Email address").fill("identity@example.invalid");
  await page.getByLabel("Contact number").fill("+15555550199");
  await page.getByLabel("Passport number").fill("SYNTHETIC-PASSPORT-123");
  await page.getByRole("button", { name: "Submit identity details" }).click();
  await expect(page.getByText("Identity details submitted securely; verification is pending.")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Submitted · awaiting verification/ })).toBeVisible();
  await expect(page.getByText("SYNTHETIC-PASSPORT-123")).toHaveCount(0);
  await page.goto("/dashboard/founding");
  await page.getByRole("button", { name: "Request consideration" }).click();
  await page.goto("/dashboard/investments");
  const requestedAmount = `867.${parseInt(randomUUID().slice(0, 8), 16)}1`;
  await page.getByLabel("Requested amount (USDT)").fill(requestedAmount);
  await page.getByRole("button", { name: "Record request" }).click();
  await expect(page.getByText(`${requestedAmount} USDT`)).toBeVisible();

  const context = await browser.newContext();
  const admin = await context.newPage();
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await admin.goto("/register");
    const credentials = await register(admin, "Synthetic Review Admin");
    const updated = await pool.query(`UPDATE "user" SET role = 'admin' WHERE email = $1 AND role = 'user'`, [credentials.email]);
    expect(updated.rowCount).toBe(1);
    const adminId = (await pool.query(`SELECT id FROM "user" WHERE email = $1`, [credentials.email])).rows[0].id;
    const memberId = (await pool.query(`SELECT id FROM "user" WHERE email = $1`, [memberCredentials.email])).rows[0].id;
    const depositId = randomUUID();
    const otherDepositId = randomUUID();
    await pool.query(`INSERT INTO deposit_records (id, user_id, amount_base_units, asset_code, token_decimals, network, transaction_hash, status)
      VALUES ($1,$2,600000000,'USDT',6,'synthetic-network',$3,'PENDING'),
             ($4,$5,700000000,'USDT',6,'synthetic-network',$6,'PENDING')`,
    [depositId, memberId, `synthetic-claim-${depositId}`, otherDepositId, adminId, `synthetic-claim-${otherDepositId}`]);
    await page.goto("/dashboard/deposits");
    await expect(page.getByText(`synthetic-claim-${depositId}`)).toBeVisible();
    await expect(page.getByText(`synthetic-claim-${otherDepositId}`)).toHaveCount(0);
    await expect(page.getByText("Pending · not verified")).toBeVisible();
    await expect(page.getByText("Not posted", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create simulation request" })).toBeDisabled();
    const identity = await pool.query(`SELECT s.id, d.encrypted_details FROM kyc_submissions s
      JOIN kyc_identity_details d ON d.submission_id = s.id WHERE s.user_id = $1`, [memberId]);
    expect(identity.rows).toHaveLength(1);
    const submissionId = identity.rows[0].id as string;
    expect(identity.rows[0].encrypted_details).not.toContain("SYNTHETIC-PASSPORT-123");
    const memberAccess = await page.evaluate(async (id) => {
      const response = await fetch(`/api/admin/kyc/identity/${id}`, { method: "POST" });
      return response.status;
    }, submissionId);
    expect(memberAccess).toBe(403);
    const anonymousContext = await browser.newContext();
    try {
      const anonymous = await anonymousContext.newPage();
      await anonymous.goto("/admin/monthly-roi");
      await expect(anonymous).toHaveURL(/\/login$/);
      expect(await anonymous.evaluate(async (id) => (await fetch(`/api/admin/kyc/identity/${id}`, { method: "POST" })).status, submissionId)).toBe(401);
    } finally {
      await anonymousContext.close();
    }
    const loginContext = await browser.newContext();
    try {
      const login = await loginContext.newPage();
      await login.goto("/login");
      await login.getByLabel("Email address").fill(credentials.email);
      await login.getByLabel("Password").fill(credentials.password);
      await login.getByRole("button", { name: "Sign in" }).click();
      await expect(login).toHaveURL(/\/mfa\/setup$/);
      await login.goto("/admin/monthly-roi");
      await expect(login).toHaveURL(/\/mfa\/setup$/);
      expect(await login.evaluate(async (id) => (await fetch(`/api/admin/kyc/identity/${id}`, { method: "POST" })).status, submissionId)).toBe(403);
      await login.getByLabel("Current password").fill(credentials.password);
      await login.getByRole("button", { name: "Begin setup" }).click();
      const secret = (await login.locator("code").first().textContent()) ?? "";
      expect(secret).toBeTruthy();
      await login.getByLabel("Authenticator code").fill(totp(secret));
      await login.getByRole("button", { name: "Verify and sign in again" }).click();
      await expect(login).toHaveURL(/\/login$/);
      await login.getByLabel("Email address").fill(credentials.email);
      await login.getByLabel("Password").fill(credentials.password);
      await login.getByRole("button", { name: "Sign in" }).click();
      await login.getByLabel("Authenticator code").fill(totp(secret));
      await login.getByRole("button", { name: "Verify code" }).click();
      await expect(login).toHaveURL(/\/operations$/);
      const unrelatedKyc = await pool.query("SELECT id FROM kyc_submissions WHERE user_id <> $1 LIMIT 1", [memberId]);
      expect(unrelatedKyc.rows).toHaveLength(1);
      const unrelatedSubmissionId = unrelatedKyc.rows[0].id as string;
      await pool.query(`INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id)
        VALUES ($1, $2, 'KYC_IDENTITY_ACCESSED', 'kyc_submission', $3)`,
      [randomUUID(), adminId, unrelatedSubmissionId]);
      await login.goto("/admin/kyc");
      await expect(login.getByText("SYNTHETIC-PASSPORT-123")).toHaveCount(0);
      const kycRow = login.getByRole("row").filter({ hasText: memberCredentials.email });
      await expect(kycRow).toContainText("Submitted · awaiting verification");
      const revealed = await login.evaluate(async (id) => {
        const response = await fetch(`/api/admin/kyc/identity/${id}`, { method: "POST" });
        return { status: response.status, cache: response.headers.get("cache-control"), data: await response.json() };
      }, submissionId);
      expect(revealed.status).toBe(200);
      expect(revealed.cache).toContain("no-store");
      expect(revealed.data).toEqual({ fullName: "Synthetic Identity", email: "identity@example.invalid", phone: "+15555550199", passportNumber: "SYNTHETIC-PASSPORT-123" });
      await kycRow.getByRole("button", { name: "Mark reviewing" }).click();
      await expect(kycRow).toContainText("Awaiting verification · under review");
      await kycRow.getByLabel("Rejection reason").selectOption("INCOMPLETE");
      await kycRow.getByRole("button", { name: "Reject request" }).click();
      await expect(kycRow).toContainText("Rejected · action required");
      await expect(kycRow).toContainText("Required information is incomplete");
      await expect(login.getByText("KYC_SUBMISSION_REVIEWED").first()).toBeVisible();
      await expect(kycRow).not.toContainText(unrelatedSubmissionId);
      await expect(login.getByText("SYNTHETIC-PASSPORT-123")).toHaveCount(0);
      await page.goto("/dashboard/kyc");
      await expect(page.getByRole("heading", { name: "Rejected · action required" })).toBeVisible();
      await expect(page.getByText("Required information is incomplete")).toBeVisible();
      const audit = await pool.query("SELECT action, metadata FROM audit_logs WHERE target_id = $1", [submissionId]);
      expect(audit.rows.map((row) => row.action)).toContain("KYC_IDENTITY_ACCESSED");
      expect(JSON.stringify(audit.rows)).not.toContain("SYNTHETIC-PASSPORT-123");
      await pool.query(`WITH identities AS (
          SELECT gen_random_uuid()::text AS id FROM generate_series(1, 100)
        ), members AS (
          INSERT INTO "user" (id, name, email, referral_code)
          SELECT id, 'Synthetic Pagination Member', id || '@example.invalid', replace(id, '-', '')
          FROM identities RETURNING id
        )
        INSERT INTO founding_applications (id, user_id, created_at, updated_at)
        SELECT gen_random_uuid()::text, id, '2099-01-01T00:00:00Z', '2099-01-01T00:00:00Z' FROM members`);
      await login.goto("/admin/founding");
      await expect(login.getByRole("row").filter({ hasText: memberCredentials.email })).toHaveCount(0);
      await login.getByRole("link", { name: "Next page" }).click();
      await expect(login).toHaveURL(/page=2/);
      const foundingRow = login.getByRole("row").filter({ hasText: memberCredentials.email });
      await expect(foundingRow.getByRole("button", { name: "Allocate" })).toBeDisabled();
      await foundingRow.getByLabel("Reason").fill("Synthetic review rejection");
      await foundingRow.getByRole("button", { name: "Reject" }).click();
      await expect(login).toHaveURL(/page=2/);
      await expect(foundingRow).toContainText("REJECTED");
      await foundingRow.getByText("Audit history").click();
      await expect(foundingRow).toContainText("Synthetic review rejection");
      await page.goto("/dashboard/founding");
      await expect(page.getByRole("heading", { name: "Rejected", exact: true })).toBeVisible();
      await login.goto("/admin/referrals");
      await expect(login.getByRole("heading", { name: "Sponsor tree" })).toBeVisible();
      const relationshipsNext = await login.getByRole("navigation", { name: "Sponsor relationships pages" })
        .getByRole("link", { name: "Older records" }).getAttribute("href");
      expect(relationshipsNext).toContain("relationshipsCursor=");
      await login.goto(relationshipsNext!);
      await expect(login).toHaveURL(/relationshipsCursor=/);
      await expect(login.getByRole("heading", { name: "Sponsor tree" })).toBeVisible();
      await pool.query(`INSERT INTO deposit_records (id, user_id, amount_base_units, status, created_at)
        SELECT gen_random_uuid()::text, $1, 1, 'PENDING', '2099-01-01T00:00:00Z' FROM generate_series(1, 100)`, [memberId]);
      await pool.query(`INSERT INTO retopup_requests (id, user_id, requested_base_units, idempotency_key, created_at)
        SELECT gen_random_uuid()::text, $1, 1000000000000000000000000000000000000,
          gen_random_uuid()::text, '2099-01-01T00:00:00Z' FROM generate_series(1, 100)`, [memberId]);
      await page.goto("/dashboard/deposits");
      await expect(page.getByText(`synthetic-claim-${depositId}`)).toHaveCount(0);
      await page.getByRole("navigation", { name: "Recorded deposits pages" }).getByRole("link", { name: "Next page" }).click();
      await expect(page.getByText(`synthetic-claim-${depositId}`)).toBeVisible();
      await page.goto("/dashboard/investments");
      await page.getByRole("navigation", { name: "Re-top-up requests pages" }).getByRole("link", { name: "Next page" }).click();
      await expect(page.getByText(`${requestedAmount} USDT`)).toBeVisible();
      await login.goto("/admin/records");
      await login.getByRole("navigation", { name: "Deposits pages" }).getByRole("link", { name: "Next page" }).click();
      const depositBefore = await financialSnapshot(pool);
      const depositRow = login.getByRole("row").filter({ hasText: `synthetic-claim-${depositId}` });
      await expect(depositRow.getByRole("button", { name: "Verify via provider unavailable" })).toBeDisabled();
      await depositRow.getByRole("button", { name: "Review", exact: true }).click();
      await expect(depositRow).toContainText("Under review · not verified");
      await depositRow.getByLabel("Failure reason").selectOption("CONFLICT");
      await depositRow.getByRole("button", { name: "Mark review failed" }).click();
      await expect(depositRow).toContainText("Review failed · not confirmed");
      await depositRow.getByText("Review audit history").click();
      await expect(depositRow).toContainText("Evidence is conflicting or duplicated");
      expect(await financialSnapshot(pool)).toEqual(depositBefore);
      await page.goto("/dashboard/deposits");
      await page.getByRole("navigation", { name: "Recorded deposits pages" }).getByRole("link", { name: "Next page" }).click();
      await expect(page.getByText("Review failed · not confirmed")).toBeVisible();
      await expect(page.getByText(`synthetic-claim-${otherDepositId}`)).toHaveCount(0);
      await expect(login).toHaveURL(/\/admin\/records(?:\?.*)?$/);
      await login.getByRole("navigation", { name: "Re-top-up requests pages" }).getByRole("link", { name: "Next page" }).click();
      const row = login.getByRole("row").filter({ hasText: `${requestedAmount} USDT` });
      await row.getByRole("button", { name: "Start review" }).click();
      await expect(login.getByText("Review started and audit logged. Eligibility remains undecided.")).toBeVisible();
      await expect(row.getByText("Under review")).toBeVisible();
      await page.goto("/dashboard/investments");
      await page.getByRole("navigation", { name: "Re-top-up requests pages" }).getByRole("link", { name: "Next page" }).click();
      await expect(page.getByText("Under review")).toBeVisible();
      await expect(page.getByText("Eligibility not determined")).toBeVisible();

      const month = "2024-07";
      await login.goto("/admin/monthly-roi");
      await expect(login.getByText("No monthly inputs")).toBeVisible();
      await login.getByLabel("Reporting month").fill("2023-08");
      await login.getByLabel("Performance input").fill("0");
      await login.getByLabel("Source or reason").fill("Synthetic empty month");
      await login.getByRole("button", { name: "Save draft and preview" }).click();
      await expect(login.getByText("No posted contributions recorded in this period")).toBeVisible();
      await login.getByLabel("Reporting month").fill(month);
      await login.getByLabel("Performance input").first().fill("not-a-number");
      await login.getByLabel("Source or reason").fill("Synthetic monthly business data");
      await login.getByRole("button", { name: "Save draft and preview" }).click();
      await expect(login.getByText("Enter a valid period, signed decimal and reason of 10 to 500 characters.")).toBeVisible();
      expect((await pool.query("SELECT count(*)::int AS n FROM monthly_roi_closings WHERE period = $1", [month])).rows[0].n).toBe(0);
      await login.getByLabel("Reporting month").fill(month);
      await login.getByLabel("Performance input").fill("1");
      await login.getByLabel("Source or reason").fill("short");
      await login.getByRole("button", { name: "Save draft and preview" }).click();
      expect(await login.getByLabel("Source or reason").evaluate((element: HTMLInputElement) => element.validity.tooShort)).toBe(true);

      await seedSyntheticContribution(pool, memberId, "1234500000", "2024-07-01T00:00:00.000Z");
      await seedSyntheticContribution(pool, memberId, "750250000", "2024-07-31T23:59:59.000Z");
      await seedSyntheticContribution(pool, memberId, "900000000", "2024-08-01T00:00:00.000Z");
      await pool.query(`INSERT INTO monthly_roi_closings (id, period, input_kind, value_scaled, reason, created_by)
        SELECT 'synthetic-older-lookup-' || n, n::text || '-01', 'PERCENT', 0, 'Synthetic history fixture', $1
        FROM generate_series(7000, 7100) n`, [adminId]);
      const before = await financialSnapshot(pool);
      await login.getByLabel("Reporting month").fill(month);
      await login.getByLabel("Performance input").fill("-1.25");
      await login.getByLabel("Source or reason").fill("Synthetic monthly business data");
      await login.getByRole("button", { name: "Save draft and preview" }).click();
      await expect(login.getByRole("heading", { name: `Preview · ${month}` })).toBeVisible();
      await expect(login.getByText("Entered input:")).toContainText("-1.25 %");
      await expect(login.getByRole("row").filter({ hasText: "CREATED" })).toContainText(adminId);
      const contributionRow = login.getByRole("row").filter({ hasText: "synthetic-token" });
      await expect(contributionRow).toContainText("FOUNDING");
      await expect(contributionRow).toContainText("1984.75 USDT");
      await expect(contributionRow.locator("td").nth(2)).toHaveText("2");
      const persisted = await pool.query(`SELECT count(*)::int AS n, sum(i.principal_base_units)::text AS total
        FROM investment_accounts i JOIN ledger_transactions t ON t.id = i.source_transaction_id
        JOIN deposit_records d ON d.id = t.source_id
        WHERE t.event_type = 'VERIFIED_DEPOSIT' AND t.status = 'POSTED' AND t.source_type = 'deposit_record'
          AND d.status = 'CONFIRMED' AND d.user_id = i.user_id
          AND t.created_at >= '2024-07-01T00:00:00Z' AND t.created_at < '2024-08-01T00:00:00Z'`);
      expect(persisted.rows[0]).toEqual({ n: 2, total: "1984750000" });

      await login.getByLabel("Reporting month").fill(month);
      await login.getByLabel("Performance input").first().fill("99");
      await login.getByLabel("Source or reason").fill("Synthetic duplicate attempt");
      await login.getByRole("button", { name: "Save draft and preview" }).click();
      await expect(login.getByText("A record for this period already exists; review it below.")).toBeVisible();
      await expect(login.getByText("Entered input:")).toContainText("-1.25 %");
      expect((await pool.query("SELECT count(*)::int AS n FROM monthly_roi_closings WHERE period = $1", [month])).rows[0].n).toBe(1);
      await login.getByLabel("Finalization reason").fill("Synthetic finalization reason");
      await login.getByRole("button", { name: "Finalize input only" }).click();
      await expect(login.getByRole("button", { name: "Finalize input only" })).toHaveCount(0);
      await expect(login.getByText("FINALIZED", { exact: true })).toBeVisible();
      expect(await financialSnapshot(pool)).toEqual(before);
      await login.getByLabel("Performance input").last().fill("2.5");
      await login.getByLabel("Reason", { exact: true }).fill("Synthetic correction reason");
      await login.getByRole("button", { name: "Record correction" }).click();
      await expect(login.getByText("Entered input:")).toContainText("2.5 %");
      const finalizedRow = login.getByRole("row").filter({ hasText: "FINALIZED" });
      const correctedRow = login.getByRole("row").filter({ hasText: "CORRECTED" });
      await expect(finalizedRow).toContainText("-1.25 %");
      await expect(finalizedRow).toContainText("Synthetic finalization reason");
      await expect(correctedRow).toContainText("2.5 %");
      await expect(correctedRow).toContainText("Synthetic correction reason");
      for (const auditRow of [finalizedRow, correctedRow]) {
        await expect(auditRow).toContainText(adminId);
        await expect(auditRow.locator("td").nth(4)).toHaveText(/^\d{4}-\d\d-\d\dT/);
      }
      const history = await pool.query(`SELECT e.revision, e.event_type, e.actor_user_id, e.reason
        FROM monthly_roi_events e JOIN monthly_roi_closings c ON c.id = e.closing_id
        WHERE c.period = $1 ORDER BY e.revision`, [month]);
      expect(history.rows).toEqual([
        { revision: 1, event_type: "FINALIZED", actor_user_id: adminId, reason: "Synthetic finalization reason" },
        { revision: 2, event_type: "CORRECTED", actor_user_id: adminId, reason: "Synthetic correction reason" },
      ]);
      const actions = await pool.query(`SELECT a.action FROM audit_logs a
        JOIN monthly_roi_closings c ON c.id = a.target_id WHERE c.period = $1 ORDER BY a.created_at`, [month]);
      expect(actions.rows.map((row) => row.action)).toEqual([
        "MONTHLY_ROI_INPUT_CREATED", "MONTHLY_ROI_FINALIZED", "MONTHLY_ROI_CORRECTED",
      ]);
      await login.locator('input[name="revision"]').last().evaluate((element: HTMLInputElement) => { element.value = "1"; });
      await login.getByLabel("Performance input").last().fill("3");
      await login.getByLabel("Reason", { exact: true }).fill("Synthetic stale submission");
      await login.getByRole("button", { name: "Record correction" }).click();
      await expect(login.getByText("The record changed or is unavailable. Reload and review its current history.")).toBeVisible();
      await expect(login.getByText("Entered input:")).toContainText("2.5 %");
      expect(await financialSnapshot(pool)).toEqual(before);
      await page.goto("/dashboard/activity");
      await expect(page.getByText("Monthly ROI distribution is not configured.")).toBeVisible();
      await expect(page.getByText("2.5 %", { exact: true })).toHaveCount(0);
    } finally {
      await loginContext.close();
    }
  } finally {
    await pool.end();
    await context.close();
  }
});
