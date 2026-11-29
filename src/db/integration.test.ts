import { readdir, readFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { count, eq } from "drizzle-orm";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { createAuth } from "@/lib/auth";
import { decryptPii } from "@/lib/pii";
import * as schema from "./schema";
import {
  accounts,
  businessRules,
  depositRecords,
  financialLedgerEntries,
  rateLimit,
  sessions,
  users,
} from "./schema";

const database = new PGlite();
const db = drizzle(database, { schema });
const baseURL = "http://localhost:3000";
process.env.PII_ENCRYPTION_KEY = randomBytes(32).toString("base64");
const auth = createAuth({
  database: db,
  secret: "unit-test-auth-secret-that-is-at-least-32-chars",
  baseURL,
});

async function requestAuth(
  path: string,
  method: "GET" | "POST",
  body?: Record<string, string>,
  cookie?: string,
) {
  return auth.handler(
    new Request(`${baseURL}/api/auth${path}`, {
      method,
      headers: {
        origin: baseURL,
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
}

beforeAll(async () => {
  const migrationDirectory = new URL("./migrations/", import.meta.url);
  const migrationFiles = (await readdir(migrationDirectory))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const file of migrationFiles) {
    const migration = await readFile(new URL(file, migrationDirectory), "utf8");
    const statements = migration
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);
    for (const statement of statements) {
      await database.exec(statement);
    }
  }
});

afterAll(async () => {
  await database.close();
});

describe("PostgreSQL schema and auth integration", () => {
  it("registers users with hashed passwords and creates database sessions", async () => {
    const email = `member-${randomUUID()}@usota.test`;
    const password = "Local-Test-Password-5678";
    const invalidSignup = await requestAuth("/sign-up/email", "POST", {
      name: "Synthetic Invalid Member",
      email: `invalid-${randomUUID()}@usota.test`,
      password,
      phone: "not-an-international-phone",
    });
    expect(invalidSignup.ok).toBe(false);

    const signup = await requestAuth("/sign-up/email", "POST", {
      name: "Synthetic Test Member",
      email,
      password,
      phone: "+15555550199",
    });

    expect(signup.status).toBe(200);
    const signupBody: { user?: { id: string; password?: string } } =
      await signup.json();
    expect(signupBody.user?.password).toBeUndefined();
    const userId = signupBody.user?.id;
    expect(userId).toBeTruthy();
    if (!userId) {
      throw new Error("Signup response did not contain a user id.");
    }

    const storedPassword = await db
      .select({ password: accounts.password, phone: users.phone })
      .from(accounts)
      .innerJoin(users, eq(accounts.userId, users.id))
      .where(eq(accounts.userId, userId))
      .limit(1);
    expect(storedPassword[0]?.password).toBeTruthy();
    expect(storedPassword[0]?.password).not.toBe(password);
    expect(storedPassword[0]?.password).not.toContain(password);
    expect(storedPassword[0]?.phone).not.toContain("+15555550199");
    expect(storedPassword[0]?.phone).toMatch(/^v1\./);
    const storedRateLimits = await db.select({ id: rateLimit.id }).from(rateLimit);
    expect(storedRateLimits.length).toBeGreaterThan(0);

    const signupCookieHeader = signup.headers.get("set-cookie");
    expect(signupCookieHeader).toBeTruthy();
    const signupCookie = signupCookieHeader!.split(";")[0];
    const signupSession = await requestAuth(
      "/get-session",
      "GET",
      undefined,
      signupCookie,
    );
    expect(signupSession.status).toBe(200);
    const signupLogout = await requestAuth(
      "/sign-out",
      "POST",
      {},
      signupCookie,
    );
    expect(signupLogout.status).toBe(200);

    const badLogin = await requestAuth("/sign-in/email", "POST", {
      email,
      password: "wrong-password-123",
    });
    expect(badLogin.ok).toBe(false);

    const login = await requestAuth("/sign-in/email", "POST", {
      email,
      password,
    });
    expect(login.status).toBe(200);
    const cookieHeader = login.headers.get("set-cookie");
    expect(cookieHeader).toBeTruthy();
    const cookie = cookieHeader!.split(";")[0];

    const sessionResponse = await requestAuth(
      "/get-session",
      "GET",
      undefined,
      cookie,
    );
    expect(sessionResponse.status).toBe(200);
    const sessionBody: { user?: { id: string } } = await sessionResponse.json();
    expect(sessionBody.user?.id).toBe(userId);

    const updatePhone = await requestAuth(
      "/update-user",
      "POST",
      { phone: "+15555550198" },
      cookie,
    );
    expect(updatePhone.status).toBe(200);
    const updatedUser = await db
      .select({ phone: users.phone })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    expect(updatedUser[0]?.phone).not.toContain("+15555550198");
    expect(decryptPii(updatedUser[0]?.phone ?? "", process.env.PII_ENCRYPTION_KEY!)).toBe(
      "+15555550198",
    );

    const logout = await requestAuth("/sign-out", "POST", {}, cookie);
    expect(logout.status).toBe(200);
    const remaining = await db
      .select({ value: count() })
      .from(sessions)
      .where(eq(sessions.userId, userId));
    expect(remaining[0]?.value).toBe(0);
  });

  it("enforces foreign keys and duplicate transaction/idempotency protection", async () => {
    const userId = randomUUID();
    await db.insert(users).values({
      id: userId,
      name: "Synthetic Ledger Test",
      email: `ledger-${userId}@usota.test`,
    });

    const record = {
      id: randomUUID(),
      userId,
      amountBaseUnits: "1000000",
      assetCode: "USDT",
      tokenDecimals: 6,
      transactionHash: "synthetic-transaction-hash",
      network: null,
      tokenContract: null,
      senderAddress: null,
      receiverAddress: null,
      status: "PENDING" as const,
    };
    await db.insert(depositRecords).values(record);
    await expect(db.insert(depositRecords).values({ ...record, id: randomUUID() })).rejects.toThrow();

    const ledgerEntry = {
      id: randomUUID(),
      userId,
      entryType: "DEPOSIT" as const,
      status: "PENDING" as const,
      amountBaseUnits: "1000000",
      assetCode: "USDT",
      tokenDecimals: 6,
      idempotencyKey: "synthetic-idempotency-key",
    };
    await db.insert(financialLedgerEntries).values(ledgerEntry);
    await expect(
      db
        .insert(financialLedgerEntries)
        .values({ ...ledgerEntry, id: randomUUID() }),
    ).rejects.toThrow();
    await expect(
      db
        .update(financialLedgerEntries)
        .set({ status: "REVERSED" })
        .where(eq(financialLedgerEntries.id, ledgerEntry.id)),
    ).rejects.toThrow();
    await expect(
      db.insert(depositRecords).values({
        ...record,
        id: randomUUID(),
        userId: randomUUID(),
        transactionHash: "another-synthetic-hash",
      }),
    ).rejects.toThrow();
    await expect(
      db.insert(depositRecords).values({
        ...record,
        id: randomUUID(),
        transactionHash: `synthetic-confirmed-${randomUUID()}`,
        status: "CONFIRMED",
      }),
    ).rejects.toThrow();
  });

  it("persists business-rule statuses in PostgreSQL", async () => {
    await db.insert(businessRules).values({
      id: `rule-${randomUUID()}`,
      label: "Synthetic pending rule",
      value: "Not approved",
      status: "PENDING_CLARIFICATION",
      sortOrder: 1,
    });
    const rows = await db.select().from(businessRules);
    expect(rows.some((rule) => rule.status === "PENDING_CLARIFICATION")).toBe(true);
  });
});
