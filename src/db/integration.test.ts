import { readdir, readFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { count, eq, like } from "drizzle-orm";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { createAuth } from "@/lib/auth";
import { consumeActionLimit } from "@/lib/action-rate-limit";
import { decryptPii } from "@/lib/pii";
import { buildSyntheticRuleScenarios } from "@/lib/referral-rule-simulation";
import * as schema from "./schema";
import {
  accounts,
  businessRules,
  depositRecords,
  depositRequestEvents,
  depositRequests,
  auditLogs,
  binaryPlacements,
  binaryTreeSettings,
  financialLedgerEntries,
  investmentAccountEvents,
  investmentAccounts,
  ledgerAccounts,
  ledgerPostings,
  ledgerTransactions,
  rateLimit,
  sessions,
  serviceRequestEvents,
  serviceRequests,
  simulatedDepositEvents,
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

async function createVerifiedDepositEvent(input: {
  idempotencyKey?: string;
  sourceAmount?: string;
  postingAmount?: string;
}) {
  const userId = randomUUID();
  const depositId = randomUUID();
  const transactionId = randomUUID();
  const tokenIdentity = {
    assetCode: "USDT",
    tokenDecimals: 6,
    network: "synthetic-network",
    tokenContract: "synthetic-token-contract",
  };
  const amount = input.sourceAmount ?? "1000000";
  const postingAmount = input.postingAmount ?? amount;
  const platformAccountId = randomUUID();
  const memberAccountId = randomUUID();
  const investmentAccountId = randomUUID();

  const result = await db.transaction(async (tx) => {
    await tx.insert(users).values({
      id: userId,
      name: "Synthetic Double Entry Member",
      email: `double-entry-${userId}@usota.test`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    });
    await tx.insert(depositRecords).values({
      id: depositId,
      userId,
      amountBaseUnits: amount,
      ...tokenIdentity,
      transactionHash: `synthetic-chain-hash-${depositId}`,
      senderAddress: "synthetic-sender",
      receiverAddress: "synthetic-receiver",
      status: "CONFIRMED",
    });
    const inserted = await tx
      .insert(ledgerTransactions)
      .values({
        id: transactionId,
        eventType: "VERIFIED_DEPOSIT",
        idempotencyKey: input.idempotencyKey ?? `deposit:${depositId}`,
        sourceType: "deposit_record",
        sourceId: depositId,
        reason: "Synthetic integration test posting",
        createdBy: userId,
        verifiedBy: userId,
        verifiedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: ledgerTransactions.id });
    if (!inserted[0]) {
      return "DUPLICATE";
    }

    await tx.insert(ledgerAccounts).values([
      {
        id: platformAccountId,
        code: `test-platform:${platformAccountId}`,
        label: "Synthetic test custody",
        accountType: "ASSET",
        ownerUserId: null,
        ...tokenIdentity,
      },
      {
        id: memberAccountId,
        code: `test-member:${memberAccountId}`,
        label: "Synthetic member principal",
        accountType: "LIABILITY",
        ownerUserId: userId,
        ...tokenIdentity,
      },
    ]);
    await tx.insert(ledgerPostings).values([
      {
        id: randomUUID(),
        transactionId,
        accountId: platformAccountId,
        direction: "DEBIT",
        amountBaseUnits: postingAmount,
        ...tokenIdentity,
      },
      {
        id: randomUUID(),
        transactionId,
        accountId: memberAccountId,
        direction: "CREDIT",
        amountBaseUnits: postingAmount,
        ...tokenIdentity,
      },
    ]);
    await tx.insert(investmentAccounts).values({
      id: investmentAccountId,
      userId,
      phase: "FOUNDING",
      principalBaseUnits: postingAmount,
      sourceTransactionId: transactionId,
      status: "PENDING_RULES",
      ...tokenIdentity,
    });
    await tx.insert(investmentAccountEvents).values({
      id: randomUUID(),
      investmentAccountId,
      action: "CREATED",
      status: "PENDING_RULES",
      actorUserId: userId,
      reason: "Synthetic account creation event",
    });
    return "POSTED";
  });
  return { userId, depositId, transactionId, result };
}

async function createPendingSimulationRequest() {
  const userId = randomUUID();
  const requestId = randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(users).values({
      id: userId,
      name: "Synthetic Deposit Request Member",
      email: `simulation-${userId}@usota.test`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    });
    await tx.insert(depositRequests).values({
      id: requestId,
      userId,
      amountBaseUnits: "1250000",
      simulationDecimals: 6,
      assetCode: "USDT",
      status: "REQUESTED",
      simulationOnly: true,
    });
    await tx.insert(depositRequestEvents).values({
      id: randomUUID(),
      depositRequestId: requestId,
      eventType: "REQUEST_CREATED",
      fromStatus: null,
      toStatus: "REQUESTED",
      actorUserId: userId,
      reason: "Synthetic simulation request created.",
    });
    await tx.update(depositRequests)
      .set({ status: "PENDING_VERIFICATION" })
      .where(eq(depositRequests.id, requestId));
    await tx.insert(depositRequestEvents).values({
      id: randomUUID(),
      depositRequestId: requestId,
      eventType: "SIMULATED_VERIFICATION_QUEUED",
      fromStatus: "REQUESTED",
      toStatus: "PENDING_VERIFICATION",
      actorUserId: userId,
      reason: "Synthetic simulation request queued.",
    });
  });
  return { userId, requestId };
}

async function postSimulatedLedgerRecord(input: {
  userId: string;
  requestId: string;
  providerEventId?: string;
  amountBaseUnits?: string;
  network?: string;
  tokenContract?: string;
  postingAmount?: string;
}) {
  const providerEventId = input.providerEventId ?? randomUUID();
  const transactionHash = `SIMULATED-${providerEventId}`;
  const transactionId = randomUUID();
  const platformAccountId = randomUUID();
  const memberAccountId = randomUUID();
  const tokenIdentity = {
    assetCode: "USDT",
    tokenDecimals: 6,
    network: input.network ?? "SIMULATION_ONLY",
    tokenContract: input.tokenContract ?? "SYNTHETIC_USDT_NO_VALUE",
  };
  return db.transaction(async (tx) => {
    const request = await tx
      .select()
      .from(depositRequests)
      .where(eq(depositRequests.id, input.requestId))
      .for("update")
      .limit(1);
    if (request[0]?.status === "VERIFIED") {
      return "ALREADY_VERIFIED" as const;
    }
    const amountBaseUnits = input.amountBaseUnits ?? "1250000";
    const insertedEvent = await tx
      .insert(simulatedDepositEvents)
      .values({
        id: randomUUID(),
        depositRequestId: input.requestId,
        providerEventId,
        transactionHash,
        amountBaseUnits,
        ...tokenIdentity,
        senderAddress: "SIMULATED_SENDER",
        receiverAddress: "SIMULATED_RECEIVER",
        signature: "synthetic-test-signature",
        signatureVerified: true,
        result: "ACCEPTED",
        resultReason: "Authenticated by the synthetic integration harness.",
      })
      .onConflictDoNothing()
      .returning({ id: simulatedDepositEvents.id });
    if (!insertedEvent[0]) {
      return "DUPLICATE" as const;
    }
    await tx.insert(ledgerTransactions).values({
      id: transactionId,
      eventType: "SIMULATED_DEPOSIT",
      status: "POSTED",
      idempotencyKey: `simulated-deposit:${providerEventId}`,
      sourceType: "simulated_deposit_request",
      sourceId: input.requestId,
      reason: "Synthetic integration test ledger posting.",
      createdBy: input.userId,
      verifiedBy: input.userId,
      verifiedAt: new Date(),
    });
    await tx.insert(ledgerAccounts).values([
      {
        id: platformAccountId,
        code: `sim-test-custody:${platformAccountId}`,
        label: "Simulation test custody",
        accountType: "ASSET",
        ownerUserId: null,
        ...tokenIdentity,
      },
      {
        id: memberAccountId,
        code: `sim-test-member:${memberAccountId}`,
        label: "Simulation test member",
        accountType: "LIABILITY",
        ownerUserId: input.userId,
        ...tokenIdentity,
      },
    ]);
    const postingAmount = input.postingAmount ?? amountBaseUnits;
    await tx.insert(ledgerPostings).values([
      {
        id: randomUUID(),
        transactionId,
        accountId: platformAccountId,
        direction: "DEBIT",
        amountBaseUnits: postingAmount,
        ...tokenIdentity,
      },
      {
        id: randomUUID(),
        transactionId,
        accountId: memberAccountId,
        direction: "CREDIT",
        amountBaseUnits: postingAmount,
        ...tokenIdentity,
      },
    ]);
    await tx.update(depositRequests)
      .set({ status: "VERIFIED", ledgerTransactionId: transactionId })
      .where(eq(depositRequests.id, input.requestId));
    await tx.insert(depositRequestEvents).values({
      id: randomUUID(),
      depositRequestId: input.requestId,
      eventType: "SIMULATED_EVENT_VERIFIED",
      fromStatus: "PENDING_VERIFICATION",
      toStatus: "VERIFIED",
      actorUserId: input.userId,
      providerEventId,
      reason: "Synthetic event accepted and balanced ledger row recorded.",
    });
    return "VERIFIED_AND_RECORDED" as const;
  });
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
  it("fails closed on 0008 and supports authentication after applying 0009", async () => {
    const isolated = new PGlite();
    const migrationDirectory = new URL("./migrations/", import.meta.url);
    const migrationFiles = (await readdir(migrationDirectory))
      .filter((file) => file.endsWith(".sql"))
      .sort();
    const apply = async (file: string) => {
      const migration = await readFile(new URL(file, migrationDirectory), "utf8");
      for (const statement of migration.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
        await isolated.exec(statement);
      }
    };
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const file of migrationFiles.filter((file) => file.startsWith("000") && file < "0009")) {
        await apply(file);
      }
      const isolatedDb = drizzle(isolated, { schema });
      const isolatedAuth = createAuth({
        database: isolatedDb,
        secret: randomBytes(32).toString("base64"),
        baseURL,
      });
      const email = `migration-${randomUUID()}@example.invalid`;
      const password = `Synthetic-${randomUUID()}!`;
      const call = (path: string, method: "GET" | "POST", body?: object, cookie?: string) =>
        isolatedAuth.handler(new Request(`${baseURL}/api/auth${path}`, {
          method,
          headers: {
            origin: baseURL,
            "content-type": "application/json",
            ...(cookie ? { cookie } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }));
      const signupBody = { name: "Synthetic Migration Test", email, password, phone: "+15555550199" };

      await expect(isolatedDb.select().from(schema.users).limit(1)).rejects.toThrow();
      await expect(isolatedDb.select().from(schema.sessions).limit(1)).rejects.toThrow();
      expect((await call("/sign-up/email", "POST", signupBody)).status).toBe(500);
      expect((await call("/sign-in/email", "POST", { email, password })).status).toBe(500);
      const before = await isolated.query<{ users: number; sessions: number }>(
        'SELECT (SELECT count(*)::int FROM "user") AS users, (SELECT count(*)::int FROM "session") AS sessions',
      );
      expect(before.rows[0]).toEqual({ users: 0, sessions: 0 });

      const mfaMigration = migrationFiles.find((file) => file.startsWith("0009_"));
      if (!mfaMigration) throw new Error("Migration 0009 is missing.");
      await apply(mfaMigration);
      const signup = await call("/sign-up/email", "POST", signupBody);
      expect(signup.status).toBe(200);
      const signupCookie = signup.headers.get("set-cookie")?.split(";")[0];
      expect(signupCookie).toBeTruthy();
      expect((await call("/sign-out", "POST", {}, signupCookie)).status).toBe(200);

      const login = await call("/sign-in/email", "POST", { email, password });
      expect(login.status).toBe(200);
      const loginCookie = login.headers.get("set-cookie")?.split(";")[0];
      expect(loginCookie).toBeTruthy();
      const session = await call("/get-session", "GET", undefined, loginCookie);
      expect(session.status).toBe(200);
      expect(await session.json()).toMatchObject({
        user: { email, twoFactorEnabled: false },
        session: { mfaVerified: false },
      });
    } finally {
      logError.mockRestore();
      await isolated.close();
    }
  });

  it("denies new sessions for suspended accounts and permits sign-in after reactivation", async () => {
    const email = `suspended-${randomUUID()}@example.invalid`;
    const password = `Synthetic-${randomUUID()}!`;
    try {
      const signup = await requestAuth("/sign-up/email", "POST", {
        name: "Synthetic Suspended Member",
        email,
        password,
        phone: "+15555550199",
      });
      expect(signup.status).toBe(200);
      const { user } = await signup.json() as { user: { id: string } };
      const cookie = signup.headers.get("set-cookie")?.split(";")[0];
      expect(cookie).toBeTruthy();
      await db.update(users).set({ accountStatus: "SUSPENDED" }).where(eq(users.id, user.id));
      const existing = await requestAuth("/get-session", "GET", undefined, cookie);
      expect(existing.status).toBe(403);
      const passwordChange = await requestAuth("/change-password", "POST", {
        currentPassword: password,
        newPassword: `Replacement-${randomUUID()}!`,
      }, cookie);
      expect(passwordChange.status).toBe(403);
      const signOut = await requestAuth("/sign-out", "POST", {}, cookie);
      expect(signOut.status).toBe(200);
      await db.delete(sessions).where(eq(sessions.userId, user.id));

      const suspended = await requestAuth("/sign-in/email", "POST", { email, password });
      expect(suspended.status).toBe(403);
      expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(0);

      await db.update(users).set({ accountStatus: "ACTIVE" }).where(eq(users.id, user.id));
      const active = await requestAuth("/sign-in/email", "POST", { email, password });
      expect(active.status).toBe(200);
    } finally {
      await db.delete(rateLimit).where(like(rateLimit.key, "%|/sign-in/email"));
      await db.delete(rateLimit).where(like(rateLimit.key, "%|/sign-up/email"));
    }
  });

  it("atomically limits actions by server-side account and resets after the window", async () => {
    const userId = randomUUID();
    const execute = (query: import("drizzle-orm").SQL) => db.execute(query);
    const now = Date.now();
    const attempts = await Promise.all(
      Array.from({ length: 40 }, () =>
        consumeActionLimit(execute, userId, "client", now),
      ),
    );
    expect(attempts.filter(Boolean)).toHaveLength(30);
    expect(await consumeActionLimit(execute, randomUUID(), "client", now)).toBe(true);
    expect(await consumeActionLimit(execute, userId, "operations", now)).toBe(true);
    expect(await consumeActionLimit(execute, userId, "client", now + 60_000)).toBe(true);
  });

  it("fails closed when the rate-limit store is unavailable", async () => {
    await expect(
      consumeActionLimit(async () => {
        throw new Error("database unavailable");
      }, randomUUID(), "client"),
    ).rejects.toThrow("database unavailable");
  });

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
      role: "admin",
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
      .select({
        password: accounts.password,
        phone: users.phone,
        role: users.role,
      })
      .from(accounts)
      .innerJoin(users, eq(accounts.userId, users.id))
      .where(eq(accounts.userId, userId))
      .limit(1);
    expect(storedPassword[0]?.password).toBeTruthy();
    expect(storedPassword[0]?.password).not.toBe(password);
    expect(storedPassword[0]?.password).not.toContain(password);
    expect(storedPassword[0]?.phone).not.toContain("+15555550199");
    expect(storedPassword[0]?.phone).toMatch(/^v1\./);
    expect(storedPassword[0]?.role).toBe("user");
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
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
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

  it("enforces balanced double entry, verified-source matching, and append-only history", async () => {
    const event = await createVerifiedDepositEvent({});
    const entries = await db
      .select()
      .from(ledgerPostings)
      .where(eq(ledgerPostings.transactionId, event.transactionId));
    expect(entries).toHaveLength(2);
    expect(entries[0]?.amountBaseUnits).toBe(entries[1]?.amountBaseUnits);

    await expect(
      db
        .update(ledgerPostings)
        .set({ amountBaseUnits: "1" })
        .where(eq(ledgerPostings.transactionId, event.transactionId)),
    ).rejects.toThrow();
    await expect(
      db
        .delete(ledgerTransactions)
        .where(eq(ledgerTransactions.id, event.transactionId)),
    ).rejects.toThrow();
    await expect(
      db
        .update(depositRecords)
        .set({ amountBaseUnits: "2" })
        .where(eq(depositRecords.id, event.depositId)),
    ).rejects.toThrow();
  });

  it("rejects a balanced deposit posting if it does not match the confirmed source amount", async () => {
    await expect(
      createVerifiedDepositEvent({
        sourceAmount: "1000000",
        postingAmount: "999999",
      }),
    ).rejects.toThrow();
  });

  it("records accepted simulation events as a balanced, simulation-only ledger transaction", async () => {
    const request = await createPendingSimulationRequest();
    const result = await postSimulatedLedgerRecord(request);
    expect(result).toBe("VERIFIED_AND_RECORDED");

    const storedRequest = await db
      .select()
      .from(depositRequests)
      .where(eq(depositRequests.id, request.requestId))
      .limit(1);
    expect(storedRequest[0]?.status).toBe("VERIFIED");
    expect(storedRequest[0]?.ledgerTransactionId).toBeTruthy();

    const transaction = await db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.id, storedRequest[0]!.ledgerTransactionId!))
      .limit(1);
    expect(transaction[0]?.eventType).toBe("SIMULATED_DEPOSIT");
    expect(transaction[0]?.sourceType).toBe("simulated_deposit_request");

    const postings = await db
      .select()
      .from(ledgerPostings)
      .where(eq(ledgerPostings.transactionId, transaction[0]!.id));
    expect(postings).toHaveLength(2);
    expect(postings.map((posting) => posting.direction).sort()).toEqual([
      "CREDIT",
      "DEBIT",
    ]);
    expect(postings[0]?.amountBaseUnits).toBe("1250000");
    expect(postings[1]?.amountBaseUnits).toBe("1250000");
    expect(postings.every((posting) =>
      posting.network === "SIMULATION_ONLY" &&
      posting.tokenContract === "SYNTHETIC_USDT_NO_VALUE"
    )).toBe(true);

    const history = await db
      .select()
      .from(depositRequestEvents)
      .where(eq(depositRequestEvents.depositRequestId, request.requestId));
    expect(history.map((event) => event.toStatus)).toContain("VERIFIED");
    await expect(
      db
        .delete(depositRequestEvents)
        .where(eq(depositRequestEvents.depositRequestId, request.requestId)),
    ).rejects.toThrow();
  });

  it.each([
    ["incorrect amount", { amountBaseUnits: "1250001" }],
    ["wrong network", { network: "UNAPPROVED_NETWORK" }],
    ["wrong token identifier", { tokenContract: "UNAPPROVED_TOKEN" }],
  ])("rejects a simulation ledger source with %s", async (_label, payload) => {
    const request = await createPendingSimulationRequest();
    await expect(
      postSimulatedLedgerRecord({ ...request, ...payload }),
    ).rejects.toThrow();

    const storedRequest = await db
      .select()
      .from(depositRequests)
      .where(eq(depositRequests.id, request.requestId))
      .limit(1);
    expect(storedRequest[0]?.status).toBe("PENDING_VERIFICATION");
    expect(storedRequest[0]?.ledgerTransactionId).toBeNull();
    const transactions = await db
      .select({ value: count() })
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.sourceId, request.requestId));
    expect(transactions[0]?.value).toBe(0);
    const events = await db
      .select({ value: count() })
      .from(simulatedDepositEvents)
      .where(eq(simulatedDepositEvents.depositRequestId, request.requestId));
    expect(events[0]?.value).toBe(0);
  });

  it("rolls back accepted event and ledger rows when a database posting fails", async () => {
    const request = await createPendingSimulationRequest();
    await expect(
      postSimulatedLedgerRecord({ ...request, postingAmount: "0" }),
    ).rejects.toThrow();

    const requests = await db
      .select()
      .from(depositRequests)
      .where(eq(depositRequests.id, request.requestId))
      .limit(1);
    expect(requests[0]?.status).toBe("PENDING_VERIFICATION");
    const acceptedEvents = await db
      .select({ value: count() })
      .from(simulatedDepositEvents)
      .where(eq(simulatedDepositEvents.depositRequestId, request.requestId));
    expect(acceptedEvents[0]?.value).toBe(0);
    const transactions = await db
      .select({ value: count() })
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.sourceId, request.requestId));
    expect(transactions[0]?.value).toBe(0);
  });

  it("serializes concurrent processing and makes event replays idempotent", async () => {
    const request = await createPendingSimulationRequest();
    const providerEventId = randomUUID();
    const results = await Promise.all([
      postSimulatedLedgerRecord({ ...request, providerEventId }),
      postSimulatedLedgerRecord({ ...request, providerEventId }),
    ]);
    expect(results.sort()).toEqual([
      "ALREADY_VERIFIED",
      "VERIFIED_AND_RECORDED",
    ]);
    expect(
      await postSimulatedLedgerRecord({ ...request, providerEventId }),
    ).toBe("ALREADY_VERIFIED");

    const transactions = await db
      .select({ value: count() })
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.sourceId, request.requestId));
    const events = await db
      .select({ value: count() })
      .from(simulatedDepositEvents)
      .where(eq(simulatedDepositEvents.depositRequestId, request.requestId));
    expect(transactions[0]?.value).toBe(1);
    expect(events[0]?.value).toBe(1);
  });

  it("routes rejected synthetic events to review without ledger posting", async () => {
    const request = await createPendingSimulationRequest();
    await db.transaction(async (tx) => {
      const providerEventId = randomUUID();
      await tx.insert(simulatedDepositEvents).values({
        id: randomUUID(),
        depositRequestId: request.requestId,
        providerEventId,
        transactionHash: `SIMULATED-${providerEventId}`,
        amountBaseUnits: "1250001",
        assetCode: "USDT",
        tokenDecimals: 6,
        network: "SIMULATION_ONLY",
        tokenContract: "SYNTHETIC_USDT_NO_VALUE",
        senderAddress: "SIMULATED_SENDER",
        receiverAddress: "SIMULATED_RECEIVER",
        signature: "synthetic-test-signature",
        signatureVerified: true,
        result: "REJECTED",
        resultReason: "Synthetic amount did not match the request.",
      });
      await tx.update(depositRequests)
        .set({ status: "UNDER_REVIEW" })
        .where(eq(depositRequests.id, request.requestId));
      await tx.insert(depositRequestEvents).values({
        id: randomUUID(),
        depositRequestId: request.requestId,
        eventType: "SIMULATED_EVENT_REJECTED",
        fromStatus: "PENDING_VERIFICATION",
        toStatus: "UNDER_REVIEW",
        actorUserId: request.userId,
        providerEventId,
        reason: "Synthetic amount did not match the request; review required.",
      });
    });

    const storedRequest = await db
      .select()
      .from(depositRequests)
      .where(eq(depositRequests.id, request.requestId))
      .limit(1);
    expect(storedRequest[0]?.status).toBe("UNDER_REVIEW");
    expect(storedRequest[0]?.ledgerTransactionId).toBeNull();
    const transactions = await db
      .select({ value: count() })
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.sourceId, request.requestId));
    expect(transactions[0]?.value).toBe(0);
  });

  it("prevents duplicate ledger events under concurrent idempotency-key use", async () => {
    const idempotencyKey = `concurrent-${randomUUID()}`;
    const results = await Promise.allSettled([
      createVerifiedDepositEvent({ idempotencyKey }),
      createVerifiedDepositEvent({ idempotencyKey }),
    ]);
    const successful = results.filter(
      (result) => result.status === "fulfilled" && result.value.result === "POSTED",
    );
    const duplicates = results.filter(
      (result) => result.status === "fulfilled" && result.value.result === "DUPLICATE",
    );
    expect(successful).toHaveLength(1);
    expect(duplicates).toHaveLength(1);
  });

  it("keeps binary placement disabled and blocks direct placement records", async () => {
    const settings = await db.select().from(binaryTreeSettings).limit(1);
    expect(settings[0]?.placementEnabled).toBe(false);
    expect(settings[0]?.volumeCalculationsEnabled).toBe(false);

    const userId = randomUUID();
    const sponsorId = randomUUID();
    const parentId = randomUUID();
    await db.insert(users).values([
      {
        id: userId,
        name: "Synthetic Binary Member",
        email: `binary-${userId}@usota.test`,
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
      },
      {
        id: sponsorId,
        name: "Synthetic Binary Sponsor",
        email: `binary-${sponsorId}@usota.test`,
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
      },
      {
        id: parentId,
        name: "Synthetic Binary Parent",
        email: `binary-${parentId}@usota.test`,
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
      },
    ]);
    await expect(
      db.insert(binaryPlacements).values({
        id: randomUUID(),
        userId,
        sponsorUserId: sponsorId,
        parentUserId: parentId,
        leg: "LEFT",
        createdBy: sponsorId,
      }),
    ).rejects.toThrow();
  });

  it("persists direct sponsor attribution and keeps hypothetical scenarios out of the ledger", async () => {
    const sponsorId = randomUUID();
    const memberId = randomUUID();
    await db.insert(users).values([
      {
        id: sponsorId,
        name: "Synthetic Referral Sponsor",
        email: `referral-sponsor-${sponsorId}@usota.test`,
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
      },
      {
        id: memberId,
        name: "Synthetic Referred Member",
        email: `referral-member-${memberId}@usota.test`,
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
        referredById: sponsorId,
      },
    ]);

    const storedMember = await db
      .select({ referredById: users.referredById })
      .from(users)
      .where(eq(users.id, memberId))
      .limit(1);
    expect(storedMember[0]?.referredById).toBe(sponsorId);

    const before = await db
      .select({ value: count() })
      .from(ledgerTransactions);
    const scenario = buildSyntheticRuleScenarios();
    const after = await db
      .select({ value: count() })
      .from(ledgerTransactions);

    expect(scenario.binaryMatch.hypotheticalMatchBaseUnits).toBe(20_000_000n);
    expect(after[0]?.value).toBe(before[0]?.value);
  });

  it("stores travel requests, keeps event history immutable, and guards status transitions", async () => {
    const userId = randomUUID();
    const requestId = randomUUID();
    const eventId = randomUUID();
    await db.insert(users).values({
      id: userId,
      name: "Synthetic Travel Client",
      email: `travel-client-${userId}@firstflightfare.test`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    });
    await db.insert(serviceRequests).values({
      id: requestId,
      reference: `FFF-202611-${requestId.replaceAll("-", "").slice(0, 8).toUpperCase()}`,
      userId,
      moduleKey: "travel",
      serviceType: "FLIGHT_SEARCH",
      subject: "Synthetic itinerary enquiry",
      tripDetails: {
        tripType: "ONE_WAY",
        passengers: 1,
        cabinClass: "ECONOMY",
        legs: [{ origin: "JFK", destination: "LHR", date: "2027-01-15" }],
      },
    });
    await db.insert(serviceRequestEvents).values({
      id: eventId,
      serviceRequestId: requestId,
      eventType: "REQUEST_SUBMITTED",
      visibility: "CLIENT",
      actorUserId: userId,
      message: "Synthetic request for an integration test.",
    });

    await db
      .update(serviceRequests)
      .set({ status: "UNDER_REVIEW" })
      .where(eq(serviceRequests.id, requestId));
    await expect(
      db
        .update(serviceRequests)
        .set({ status: "SUBMITTED" })
        .where(eq(serviceRequests.id, requestId)),
    ).rejects.toThrow();
    await expect(
      db
        .update(serviceRequestEvents)
        .set({ message: "Changed after original submission." })
        .where(eq(serviceRequestEvents.id, eventId)),
    ).rejects.toThrow();
    await expect(
      db.delete(serviceRequestEvents).where(eq(serviceRequestEvents.id, eventId)),
    ).rejects.toThrow();

    const stored = await db
      .select({
        status: serviceRequests.status,
        moduleKey: serviceRequests.moduleKey,
      })
      .from(serviceRequests)
      .where(eq(serviceRequests.id, requestId))
      .limit(1);
    expect(stored[0]).toEqual({ status: "UNDER_REVIEW", moduleKey: "travel" });
    const storedEvent = await db
      .select({ message: serviceRequestEvents.message })
      .from(serviceRequestEvents)
      .where(eq(serviceRequestEvents.id, eventId))
      .limit(1);
    expect(storedEvent[0]?.message).toBe(
      "Synthetic request for an integration test.",
    );
  });

  it("keeps immutable audit history without blocking account deletion", async () => {
    const userId = randomUUID();
    const auditId = randomUUID();
    await db.insert(users).values({
      id: userId,
      name: "Synthetic Retention Test",
      email: `retention-${userId}@usota.test`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    });
    await db.insert(auditLogs).values({
      id: auditId,
      actorUserId: userId,
      action: "SYNTHETIC_RETENTION_TEST",
      targetType: "test",
      targetId: userId,
    });

    await db.delete(users).where(eq(users.id, userId));

    const retained = await db
      .select({ actorUserId: auditLogs.actorUserId })
      .from(auditLogs)
      .where(eq(auditLogs.id, auditId))
      .limit(1);
    expect(retained[0]?.actorUserId).toBe(userId);
  });

  it("rate-limits repeated sign-in attempts", async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 20; attempt++) {
      const response = await requestAuth("/sign-in/email", "POST", {
        email: "nonexistent@example.test",
        password: "invalid-password",
      });
      statuses.push(response.status);
      if (response.status === 429) break;
    }
    expect(statuses).toContain(401);
    expect(statuses).toContain(429);
  });

  it("does not let spoofed client IP headers bypass sign-in limits", async () => {
    const signInKey = like(rateLimit.key, "%|/sign-in/email");
    await db.delete(rateLimit).where(signInKey);
    try {
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 20; attempt++) {
        const spoofedIp = `203.0.113.${attempt + 1}`;
        const response = await auth.handler(new Request(`${baseURL}/api/auth/sign-in/email`, {
          method: "POST",
          headers: {
            origin: baseURL,
            "content-type": "application/json",
            "x-forwarded-for": spoofedIp,
            "x-real-ip": spoofedIp,
            "cf-connecting-ip": spoofedIp,
          },
          body: JSON.stringify({
            email: "nonexistent@example.test",
            password: "invalid-password",
          }),
        }));
        statuses.push(response.status);
        if (response.status === 429) break;
      }
      expect(statuses).toContain(401);
      expect(statuses).toContain(429);
      const buckets = await db.select().from(rateLimit).where(signInKey);
      expect(buckets).toHaveLength(1);
      expect(buckets[0].key).not.toContain("203.0.113.");
    } finally {
      await db.delete(rateLimit).where(signInKey);
    }
  });

  it("rate-limits registration and password-recovery endpoints", async () => {
    for (const path of ["/sign-up/email", "/request-password-reset"]) {
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 12; attempt++) {
        const response = await requestAuth(path, "POST", {
          email: `rate-limit-${attempt}@example.invalid`,
          password: "Synthetic-Test-Password-5678",
          name: "Synthetic Test User",
          phone: "+15555550199",
        });
        statuses.push(response.status);
        if (response.status === 429) break;
      }
      expect(statuses).toContain(429);
    }
  });
});
