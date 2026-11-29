import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { expect, test } from "@playwright/test";

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} must be configured before running browser tests.`);
  }
  return value;
}

test("travel enquiry lifecycle, client privacy and operations audit", async ({
  page,
  browser,
  baseURL,
}) => {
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
  await dates.nth(0).fill("2027-01-10");
  await dates.nth(1).fill("2027-01-15");
  await page.getByRole("button", { name: /Request travel assistance/i }).click();
  await expect(page.getByText("Origin and destination must be different.")).toBeVisible();

  await origins.nth(1).fill("LHR");
  await page.getByLabel("From · leg 2").fill("LHR");
  await page.getByLabel("To").nth(1).fill("JFK");
  await page.getByRole("button", { name: /Request travel assistance/i }).click();
  await expect(page).toHaveURL(/\/register\?next=/);

  const email = `travel-client-${randomUUID()}@firstflightfare.test`;
  const password = `Travel-Client-${randomUUID()}!`;
  const pool = new Pool({ connectionString: requiredEnv("DATABASE_URL") });
  const otherClientContext = await browser.newContext();
  const otherClient = await otherClientContext.newPage();
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  let requestId = "";
  let reference = "";

  try {
    await page.getByLabel("Full name").fill("Synthetic Travel Client");
    await page.getByLabel("Contact number").fill("+15555550199");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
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
    await otherClient.getByLabel("Email address").fill(`other-${randomUUID()}@firstflightfare.test`);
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

    await adminPage.goto("/login");
    await adminPage.getByLabel("Email address").fill("admin@usota.test");
    await adminPage.getByLabel("Password").fill(requiredEnv("DEV_ADMIN_PASSWORD"));
    await adminPage.getByRole("button", { name: "Sign in" }).click();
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
    await expect(adminPage.getByRole("heading", { name: "Synthetic client itinerary enquiry" })).toBeVisible();
    await adminPage.getByLabel("Status").selectOption("UNDER_REVIEW");
    await adminPage.getByLabel(/Client-visible update/).fill(
      "A travel operator is reviewing your enquiry.",
    );
    await adminPage.getByRole("button", { name: "Save case update" }).click();
    await expect(adminPage.getByText(/Request update saved and recorded/)).toBeVisible();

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
    await page.getByRole("textbox", { name: "Message" }).fill(
      "Synthetic client follow-up message for the browser test.",
    );
    await page.getByRole("button", { name: "Add to request" }).click();
    await expect(page.getByText("Your message was added to the request.")).toBeVisible();

    const stored = await pool.query(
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
  } finally {
    await adminContext.close();
    await otherClientContext.close();
    await pool.end();
  }
});
