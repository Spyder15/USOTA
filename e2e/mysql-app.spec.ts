import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { expect, test, type Page } from "@playwright/test";

test.skip(process.env.EXPERIMENTAL_MYSQL_IDENTITY !== "true", "Disposable MySQL identity mode only.");

function totp(secret: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret].map((character) => alphabet.indexOf(character).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((part) => parseInt(part, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", key).update(counter).digest();
  return String((hash.readUInt32BE(hash[hash.length - 1] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function register(page: Page, name: string, email: string, password: string) {
  await page.goto("/register");
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Contact number").fill("+15555550199");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/client$/);
}

test("MySQL identity, MFA, client and operations use one isolated database", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const url = process.env.MYSQL_TRAVEL_URL;
  const key = process.env.MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE;
  if (!url || !key) throw new Error("Local MySQL configuration missing.");
  const parsed = new URL(url);
  if (parsed.hostname !== "127.0.0.1" || !/^\/fff_app_test_[a-f0-9]{32}$/.test(parsed.pathname)) {
    throw new Error("A disposable local MySQL database is required.");
  }
  const pool = mysql.createPool({ uri: url, serverPublicKey: readFileSync(key), timezone: "Z" });
  const otherContext = await browser.newContext();
  const adminContext = await browser.newContext();
  const other = await otherContext.newPage();
  const admin = await adminContext.newPage();
  const password = `Synthetic-${randomUUID()}!`;
  const clientEmail = `client-${randomUUID()}@example.invalid`;
  const otherEmail = `other-${randomUUID()}@example.invalid`;
  const adminEmail = `admin-${randomUUID()}@example.invalid`;
  try {
    await register(page, "Synthetic Client", clientEmail, password);
    await page.goto("/client/profile");
    await page.getByLabel("Full name").fill("Updated Synthetic Client");
    await page.getByLabel("Contact number").fill("+15555550188");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Profile updated.")).toBeVisible();
    await page.goto("/client/requests/new");
    await page.getByLabel("Request type").selectOption("GROUP_TRAVEL");
    await page.getByLabel("Subject").fill("Synthetic MySQL travel enquiry");
    await page.getByLabel("What would you like help with?").fill("A synthetic enquiry for an isolated MySQL browser test.");
    await page.getByRole("button", { name: "Submit travel enquiry" }).click();
    await expect(page.getByRole("heading", { name: "Synthetic MySQL travel enquiry" })).toBeVisible();
    const requestId = page.url().match(/\/client\/requests\/([0-9a-f-]{36})/i)?.[1];
    if (!requestId) throw new Error("Synthetic request was not created.");
    const [clientRows] = await pool.query<RowDataPacket[]>("SELECT id FROM `user` WHERE email = ?", [clientEmail]);
    await expect(pool.execute("DELETE FROM `user` WHERE id = ?", [clientRows[0].id]))
      .rejects.toMatchObject({ code: "ER_ROW_IS_REFERENCED_2" });

    await register(other, "Other Synthetic Client", otherEmail, password);
    await other.goto(`/client/requests/${requestId}`);
    await expect(other.getByRole("heading", { name: "We can’t find that page." })).toBeVisible();
    await other.goto("/operations");
    await expect(other).toHaveURL(/\/forbidden$/);

    await register(admin, "Synthetic Administrator", adminEmail, password);
    const [adminRows] = await pool.query<RowDataPacket[]>("SELECT id FROM `user` WHERE email = ?", [adminEmail]);
    const adminId = adminRows[0]?.id;
    if (!adminId) throw new Error("Synthetic administrator was not created.");
    await pool.query("UPDATE `user` SET role = 'admin' WHERE id = ?", [adminId]);
    await pool.query("DELETE FROM `session` WHERE userId = ?", [adminId]);
    await admin.goto("/operations");
    await expect(admin).toHaveURL(/\/login/);
    await admin.getByLabel("Email address").fill(adminEmail);
    await admin.getByLabel("Password").fill(password);
    await admin.getByRole("button", { name: "Sign in" }).click();
    await expect(admin).toHaveURL(/\/mfa\/setup$/);
    await admin.getByLabel("Current password").fill(password);
    await admin.getByRole("button", { name: "Begin setup" }).click();
    const secret = await admin.locator("code").first().textContent();
    if (!secret) throw new Error("Synthetic MFA secret missing.");
    await admin.getByLabel("Authenticator code").fill(totp(secret));
    await admin.getByRole("button", { name: "Verify and sign in again" }).click();
    await expect(admin).toHaveURL(/\/login$/);
    await admin.getByLabel("Email address").fill(adminEmail);
    await admin.getByLabel("Password").fill(password);
    await admin.getByRole("button", { name: "Sign in" }).click();
    await admin.getByLabel("Authenticator code").fill(totp(secret));
    await admin.getByRole("button", { name: "Verify code" }).click();
    await expect(admin).toHaveURL(/\/operations$/);
    await admin.goto(`/operations/requests/${requestId}`);
    await expect(admin.getByText("Updated Synthetic Client", { exact: false }).first()).toBeVisible();
    await admin.getByLabel("Assigned operator").selectOption(adminId);
    await admin.getByLabel("Status").selectOption("UNDER_REVIEW");
    await admin.getByLabel(/Client-visible update/).fill("An operator is reviewing this synthetic enquiry.");
    await admin.getByRole("button", { name: "Save case update" }).click();
    await expect(admin.getByText(/Request update saved and recorded/)).toBeVisible();
    await admin.getByLabel("Internal note").fill("A synthetic internal-only operations note.");
    await admin.getByRole("button", { name: "Save internal note" }).click();
    await expect(admin.getByText("A synthetic internal-only operations note.").first()).toBeVisible();
    await page.goto(`/client/requests/${requestId}`);
    await expect(page.getByText("A synthetic internal-only operations note.")).toHaveCount(0);

    await admin.goto("/operations/staff");
    const staffRow = admin.locator("form").filter({ hasText: otherEmail });
    await staffRow.getByLabel("Role").selectOption("operations");
    await staffRow.getByLabel("Reason").fill("Synthetic access change for the browser test.");
    await staffRow.getByRole("button", { name: "Save role" }).click();
    await expect(admin.getByText("Staff access updated.")).toBeVisible();
    const otherSession = await otherContext.request.get("/api/auth/get-session");
    expect(await otherSession.json()).toBeNull();
    const [role] = await pool.query<RowDataPacket[]>("SELECT id, role FROM `user` WHERE email = ?", [otherEmail]);
    expect(role[0]?.role).toBe("operations");
    const [audit] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS count FROM travel_audit_logs WHERE action = 'OPERATIONS_ROLE_CHANGED' AND target_id = ?",
      [role[0].id],
    );
    expect(audit[0]?.count).toBe(1);
    const [request] = await pool.query<RowDataPacket[]>("SELECT status, assigned_to_id FROM service_requests WHERE id = ?", [requestId]);
    expect(request[0]?.status).toBe("UNDER_REVIEW");
    expect(request[0]?.assigned_to_id).toBe(adminId);
  } finally {
    await otherContext.close();
    await adminContext.close();
    await pool.end();
  }
});
