import { readdir, readFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { count, eq, like } from "drizzle-orm";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
vi.mock("@/server/verification-providers", () => ({
  isDepositVerificationAvailable: () => true,
  isDepositEvidenceWorkflowReady: () => true,
  isKycVerificationAvailable: () => true,
  isKycEvidenceWorkflowReady: () => true,
}));
import { createAuth } from "@/lib/auth";
import { consumeActionLimit } from "@/lib/action-rate-limit";
import { decryptPii } from "@/lib/pii";
import { buildSyntheticRuleScenarios } from "@/lib/referral-rule-simulation";
import { getLedgerSummaries } from "@/server/dashboard";
import { getMemberBinaryTeam } from "@/server/member-team";
import { getPendingReferralAssessments } from "@/server/referral-assessments";
import { getAdminContributionHistory, getLedgerReconciliation, getMemberLedgerPostings, postConfirmedDeposit, reverseManualAdjustment } from "@/server/ledger";
import { getAdminRetopupRequests, getMemberRetopupRequests, requestRetopup, transitionRetopupRequest } from "@/server/retopup";
import { createMonthlyRoiDraft, getMonthlyContributionPreview, getMonthlyRoiClosings, updateMonthlyRoiInput } from "@/server/monthly-roi";
import { accessKycIdentity, submitKycIdentity } from "@/server/kyc-identity";
import { getMemberDepositRecords, getDepositReviewHistory, reviewDeposit } from "@/server/deposit-records";
import {
  getFoundingApplication,
  getAdminFoundingApplications,
  allocateFoundingApplication,
  rejectFoundingApplication,
  requestFoundingApplication,
  withdrawFoundingApplication,
} from "@/server/founding-applications";
import { getDb } from "@/db";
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
  foundingApplications,
  foundingAllocationContributions,
  investmentAccountEvents,
  investmentAccounts,
  kycSubmissions,
  kycIdentityDetails,
  ledgerAccounts,
  ledgerPostings,
  ledgerTransactions,
  monthlyRoiClosings,
  monthlyRoiEvents,
  rateLimit,
  retopupRequests,
  retopupRequestEvents,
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
  extraHeaders?: Record<string, string>,
) {
  return auth.handler(
    new Request(`${baseURL}/api/auth${path}`, {
      method,
      headers: {
        origin: baseURL,
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
        ...extraHeaders,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
}

async function createSyntheticAdmin() {
  const id = randomUUID();
  await db.insert(users).values({
    id, name: "Synthetic Admin", email: `${id}@example.invalid`, role: "admin",
    referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
  });
  return id;
}

async function createVerifiedDepositEvent(input: {
  idempotencyKey?: string;
  sourceAmount?: string;
  postingAmount?: string;
  userId?: string;
}) {
  const userId = input.userId ?? randomUUID();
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
    if (!input.userId) {
      await tx.insert(users).values({
        id: userId,
        name: "Synthetic Double Entry Member",
        email: `double-entry-${userId}@usota.test`,
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
      });
    }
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
  return { userId, depositId, transactionId, investmentAccountId, platformAccountId, memberAccountId, result };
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
  it("isolates deposit records and audits idempotent review without confirming or posting", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const memberId = randomUUID();
    const otherId = randomUUID();
    const adminId = randomUUID();
    for (const id of [memberId, otherId, adminId]) {
      await db.insert(users).values({
        id, name: "Synthetic deposit actor", email: `${id}@example.invalid`, role: id === adminId ? "admin" : "user",
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
      });
    }
    const depositId = randomUUID();
    await db.insert(depositRecords).values({
      id: depositId, userId: memberId, amountBaseUnits: "600000000", assetCode: "USDT",
      tokenDecimals: 6, status: "PENDING", transactionHash: `synthetic-${depositId}`,
    });
    const before = await db.select({ n: count() }).from(ledgerTransactions);
    expect(await getMemberDepositRecords(otherId, appDb)).toEqual([]);
    expect((await getMemberDepositRecords(memberId, appDb))[0]).toMatchObject({ id: depositId, status: "PENDING", ledgerTransactionId: null });
    const request = { recordId: depositId, actorUserId: adminId, status: "UNDER_REVIEW" as const };
    expect(await reviewDeposit({ ...request, actorUserId: otherId }, appDb)).toBe("FORBIDDEN");
    expect(await reviewDeposit({ ...request, status: "CONFIRMED" as "UNDER_REVIEW" }, appDb)).toBe("INVALID");
    expect(await reviewDeposit(request, appDb)).toBe("UPDATED");
    expect(await reviewDeposit(request, appDb)).toBe("DUPLICATE");
    expect(await reviewDeposit({ ...request, status: "FAILED" }, appDb)).toBe("INVALID");
    expect(await reviewDeposit({ ...request, status: "FAILED", reason: "CONFLICT" }, appDb)).toBe("UPDATED");
    expect(await reviewDeposit({ ...request, status: "FAILED", reason: "CONFLICT" }, appDb)).toBe("DUPLICATE");
    expect(await reviewDeposit({ ...request, status: "FAILED", reason: "OTHER" }, appDb)).toBe("CONFLICT");
    expect(await reviewDeposit(request, appDb)).toBe("NOT_REVIEWABLE");
    expect((await getMemberDepositRecords(memberId, appDb))[0]).toMatchObject({ status: "FAILED", ledgerTransactionId: null });
    const history = await getDepositReviewHistory([depositId], appDb);
    expect(history).toHaveLength(2);
    expect(history.map((event) => event.metadata)).toContainEqual({ fromStatus: "UNDER_REVIEW", status: "FAILED", reason: "CONFLICT" });
    expect(await db.select({ n: count() }).from(ledgerTransactions)).toEqual(before);
  });

  it("encrypts identity details, gates submission and permits only audited admin access", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const memberId = randomUUID();
    const otherId = randomUUID();
    const adminId = randomUUID();
    for (const id of [memberId, otherId, adminId]) {
      await db.insert(users).values({
        id, name: "Synthetic actor", email: `${id}@example.invalid`, role: id === adminId ? "admin" : "user",
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
      });
    }
    const details = { fullName: "Synthetic Identity", email: "identity@example.invalid", phone: "+15555550199", passportNumber: "TEST-PASSPORT-ONLY" };
    vi.stubEnv("KYC_PASSPORT_COLLECTION_ENABLED", "true");
    vi.stubEnv("KYC_PRIVACY_APPROVED", "false");
    vi.stubEnv("KYC_COMPLIANCE_APPROVED", "true");
    vi.stubEnv("KYC_IDENTITY_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    try {
      expect(await submitKycIdentity(memberId, details, appDb)).toBe("DISABLED");
      vi.stubEnv("KYC_PRIVACY_APPROVED", "true");
      expect(await submitKycIdentity(memberId, { ...details, passportNumber: "" }, appDb)).toBe("INVALID");
      expect(await submitKycIdentity(memberId, details, appDb)).toBe("SUBMITTED");
      expect(await submitKycIdentity(memberId, details, appDb)).toBe("DUPLICATE");
      const [submission] = await db.select().from(kycSubmissions).where(eq(kycSubmissions.userId, memberId));
      expect(submission.status).toBe("REQUESTED");
      const [stored] = await db.select().from(kycIdentityDetails).where(eq(kycIdentityDetails.submissionId, submission.id));
      expect(stored.encryptedDetails).not.toContain(details.passportNumber);
      expect(stored.encryptedDetails).not.toContain(details.fullName);
      expect(await accessKycIdentity(submission.id, otherId, appDb)).toBeNull();
      expect(await accessKycIdentity(submission.id, memberId, appDb)).toBeNull();
      expect(await accessKycIdentity(submission.id, adminId, appDb)).toEqual(details);
      const audit = await db.select().from(auditLogs).where(eq(auditLogs.targetId, submission.id));
      expect(audit.map((entry) => entry.action).sort()).toEqual(["KYC_IDENTITY_ACCESSED", "KYC_IDENTITY_SUBMITTED"]);
      expect(JSON.stringify(audit)).not.toContain(details.passportNumber);
      expect((await db.select().from(users).where(eq(users.id, memberId)))[0].kycStatus).toBe("REQUESTED");
      const legacyId = randomUUID();
      await db.insert(kycSubmissions).values({ id: legacyId, userId: otherId, status: "REQUESTED" });
      await db.update(users).set({ kycStatus: "REQUESTED" }).where(eq(users.id, otherId));
      expect(await submitKycIdentity(otherId, details, appDb)).toBe("SUBMITTED");
      expect(await db.select().from(kycIdentityDetails).where(eq(kycIdentityDetails.submissionId, legacyId))).toHaveLength(1);
      expect(await db.select().from(kycSubmissions).where(eq(kycSubmissions.userId, otherId))).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("records, finalizes and corrects monthly inputs without posting financial entries", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const adminId = randomUUID();
    const memberId = randomUUID();
    for (const id of [adminId, memberId]) {
      await db.insert(users).values({
        id, name: "Synthetic ROI actor", email: `${id}@example.invalid`,
        role: id === adminId ? "admin" : "user",
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
      });
    }
    const event = await createVerifiedDepositEvent({ userId: memberId, sourceAmount: "1000000" });
    const period = new Date().toISOString().slice(0, 7);
    const initial = { period, inputKind: "PERCENT" as const, value: "-1.25", reason: "Synthetic business data", actorUserId: adminId };
    const before = await db.select({ n: count() }).from(ledgerTransactions);
    const reconciliationBefore = await getLedgerReconciliation(appDb);
    expect(await createMonthlyRoiDraft({ ...initial, actorUserId: memberId }, appDb)).toBe("FORBIDDEN");
    expect(await createMonthlyRoiDraft(initial, appDb)).toBe("CREATED");
    expect(await createMonthlyRoiDraft(initial, appDb)).toBe("DUPLICATE");
    const [closing] = await getMonthlyRoiClosings(appDb);
    expect(closing.period).toBe(period);
    expect((await getMonthlyRoiClosings(appDb, period))[0].id).toBe(closing.id);
    expect(await getMonthlyRoiClosings(appDb, "1000-01")).toEqual([]);
    expect(closing.currentValue).toBe((-(125n * 10n ** 34n)).toString());
    const preview = await getMonthlyContributionPreview(period, appDb);
    expect(preview.some((row) => row.phase === "FOUNDING" && BigInt(row.totalBaseUnits) >= 1_000_000n)).toBe(true);
    const change = { closingId: closing.id, actorUserId: adminId, expectedRevision: 0, reason: "Synthetic revision reason" };
    expect(await updateMonthlyRoiInput({ ...change, action: "REVISED", inputKind: "USDT_AMOUNT", value: "25.5" }, appDb)).toBe("REVISED");
    expect(await updateMonthlyRoiInput({ ...change, action: "FINALIZED" }, appDb)).toBe("STALE");
    expect(await updateMonthlyRoiInput({ ...change, actorUserId: memberId, expectedRevision: 1, action: "FINALIZED" }, appDb)).toBe("FORBIDDEN");
    expect(await updateMonthlyRoiInput({ ...change, expectedRevision: 1, action: "FINALIZED" }, appDb)).toBe("FINALIZED");
    expect(await updateMonthlyRoiInput({ ...change, expectedRevision: 2, action: "FINALIZED" }, appDb)).toBe("INVALID_STATE");
    expect(await updateMonthlyRoiInput({ ...change, expectedRevision: 2, action: "REVISED", inputKind: "PERCENT", value: "3" }, appDb)).toBe("INVALID_STATE");
    expect(await updateMonthlyRoiInput({ ...change, expectedRevision: 2, action: "CORRECTED", inputKind: "PERCENT", value: "3" }, appDb)).toBe("CORRECTED");
    const [corrected] = await getMonthlyRoiClosings(appDb);
    expect(corrected.finalized).toBe(true);
    expect(corrected.history.map((item) => item.eventType)).toEqual(["CORRECTED", "FINALIZED", "REVISED"]);
    expect((await db.select().from(auditLogs).where(eq(auditLogs.targetId, closing.id))).map((row) => row.action).sort())
      .toEqual(["MONTHLY_ROI_CORRECTED", "MONTHLY_ROI_FINALIZED", "MONTHLY_ROI_INPUT_CREATED", "MONTHLY_ROI_REVISED"]);
    await expect(db.delete(monthlyRoiClosings).where(eq(monthlyRoiClosings.id, closing.id))).rejects.toThrow();
    await expect(db.delete(monthlyRoiEvents).where(eq(monthlyRoiEvents.closingId, closing.id))).rejects.toThrow();
    expect(await db.select({ n: count() }).from(ledgerTransactions)).toEqual(before);
    expect(await getLedgerReconciliation(appDb)).toEqual(reconciliationBefore);
    expect(await db.select().from(financialLedgerEntries).where(eq(financialLedgerEntries.userId, memberId))).toEqual([]);
    expect((await getMemberLedgerPostings(memberId, appDb)).map((row) => row.transactionId)).toEqual([event.transactionId]);
  });

  it("records idempotent re-top-up requests without posting or granting eligibility", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const memberId = randomUUID();
    const otherId = randomUUID();
    const adminId = randomUUID();
    for (const id of [memberId, otherId, adminId]) {
      await db.insert(users).values({
        id, name: "Synthetic Requester", email: `${id}@example.invalid`,
        role: id === adminId ? "admin" : "user",
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
      });
    }
    const request = { userId: memberId, amount: "500.123456", idempotencyKey: randomUUID() };
    await db.update(users).set({ accountStatus: "SUSPENDED" }).where(eq(users.id, otherId));
    await expect(requestRetopup({ ...request, userId: otherId }, appDb)).rejects.toThrow("Active account required.");
    await db.update(users).set({ accountStatus: "ACTIVE" }).where(eq(users.id, otherId));
    const first = await requestRetopup(request, appDb);
    expect(first.result).toBe("REQUESTED");
    expect(await requestRetopup({ ...request, amount: "500.1234560" }, appDb))
      .toEqual({ result: "DUPLICATE", id: first.id });
    await expect(requestRetopup({ ...request, amount: "501" }, appDb)).rejects.toThrow("different amount");
    expect((await getMemberRetopupRequests(memberId, appDb)).map((row) => row.id)).toEqual([first.id]);
    expect(await getMemberRetopupRequests(otherId, appDb)).toEqual([]);
    expect((await getAdminRetopupRequests(appDb)).some((row) => row.id === first.id)).toBe(true);
    expect((await db.select().from(auditLogs).where(eq(auditLogs.targetId, first.id))).map((row) => row.action))
      .toEqual(["RETOPUP_REQUESTED"]);
    expect(await db.select().from(investmentAccounts).where(eq(investmentAccounts.userId, memberId))).toEqual([]);
    expect(await db.select().from(financialLedgerEntries).where(eq(financialLedgerEntries.userId, memberId))).toEqual([]);
    await expect(transitionRetopupRequest({ requestId: first.id, actorUserId: otherId, action: "WITHDRAWN" }, appDb)).resolves.toBe("NOT_FOUND");
    await expect(transitionRetopupRequest({ requestId: first.id, actorUserId: otherId, action: "REVIEW_STARTED" }, appDb)).resolves.toBe("FORBIDDEN");
    await expect(transitionRetopupRequest({ requestId: first.id, actorUserId: adminId, action: "REVIEW_STARTED" }, appDb)).resolves.toBe("REVIEW_STARTED");
    await expect(transitionRetopupRequest({ requestId: first.id, actorUserId: adminId, action: "REVIEW_STARTED" }, appDb)).resolves.toBe("DUPLICATE");
    expect((await getMemberRetopupRequests(memberId, appDb))[0].status).toBe("UNDER_REVIEW");
    expect((await getAdminRetopupRequests(appDb)).find((row) => row.id === first.id)?.status).toBe("UNDER_REVIEW");
    await expect(transitionRetopupRequest({ requestId: first.id, actorUserId: memberId, action: "WITHDRAWN" }, appDb)).resolves.toBe("WITHDRAWN");
    await expect(transitionRetopupRequest({ requestId: first.id, actorUserId: memberId, action: "WITHDRAWN" }, appDb)).resolves.toBe("DUPLICATE");
    await expect(transitionRetopupRequest({ requestId: first.id, actorUserId: adminId, action: "REVIEW_STARTED" }, appDb)).resolves.toBe("UNAVAILABLE");
    expect((await getMemberRetopupRequests(memberId, appDb))[0].status).toBe("WITHDRAWN");
    const events = await db.select().from(retopupRequestEvents).where(eq(retopupRequestEvents.requestId, first.id));
    expect(events.map((event) => event.eventType).sort()).toEqual(["REVIEW_STARTED", "WITHDRAWN"]);
    expect((await db.select().from(auditLogs).where(eq(auditLogs.targetId, first.id))).map((row) => row.action).sort())
      .toEqual(["RETOPUP_REQUESTED", "RETOPUP_REVIEW_STARTED", "RETOPUP_WITHDRAWN"]);
    await expect(db.delete(retopupRequestEvents).where(eq(retopupRequestEvents.id, events[0].id))).rejects.toThrow();
    const second = await requestRetopup({ ...request, idempotencyKey: randomUUID() }, appDb);
    await expect(db.insert(retopupRequestEvents).values({
      id: randomUUID(), requestId: second.id, eventType: "WITHDRAWN", actorUserId: otherId,
    })).rejects.toThrow();
    await expect(db.insert(retopupRequestEvents).values({
      id: randomUUID(), requestId: second.id, eventType: "REVIEW_STARTED", actorUserId: otherId,
    })).rejects.toThrow();
    await transitionRetopupRequest({ requestId: second.id, actorUserId: memberId, action: "WITHDRAWN" }, appDb);
    await expect(transitionRetopupRequest({ requestId: second.id, actorUserId: adminId, action: "REVIEW_STARTED" }, appDb)).resolves.toBe("UNAVAILABLE");
    await expect(db.insert(retopupRequestEvents).values({
      id: randomUUID(), requestId: second.id, eventType: "REVIEW_STARTED", actorUserId: adminId,
    })).rejects.toThrow();
    await expect(db.delete(retopupRequests).where(eq(retopupRequests.id, first.id))).rejects.toThrow();
  });

  it("assesses posted contributions against current sponsors without creating earnings", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const sponsored = await createVerifiedDepositEvent({ sourceAmount: "1000001" });
    const unsponsored = await createVerifiedDepositEvent({ sourceAmount: "2000000" });
    const sponsorId = randomUUID();
    await db.insert(users).values({
      id: sponsorId, name: "Synthetic Sponsor", email: `${sponsorId}@example.invalid`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    });
    await db.update(users).set({ referredById: sponsorId }).where(eq(users.id, sponsored.userId));
    const results = await getPendingReferralAssessments(appDb);
    const candidate = results.find((result) => result.investmentId === sponsored.investmentAccountId);
    expect(candidate?.sponsorId).toBe(sponsorId);
    expect(candidate).toMatchObject({
      ledgerTransactionId: sponsored.transactionId, depositRecordId: sponsored.depositId,
    });
    expect(candidate?.estimate?.numeratorBaseUnits).toBe(500_000_500n);
    expect(candidate?.estimate?.exactBaseUnits).toBeNull();
    expect(results.find((result) => result.investmentId === unsponsored.investmentAccountId)?.estimate).toBeNull();
    const entries = await db.select().from(financialLedgerEntries).where(eq(financialLedgerEntries.userId, sponsorId));
    expect(entries).toHaveLength(0);
    expect((await getAdminContributionHistory(appDb)).some((row) => row.id === sponsored.investmentAccountId)).toBe(true);
  });

  it("reverses a manual adjustment once with exactly opposite, audited postings", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const deposit = await createVerifiedDepositEvent({});
    const [platform] = await db.select().from(ledgerAccounts)
      .where(eq(ledgerAccounts.id, deposit.platformAccountId));
    const [member] = await db.select().from(ledgerAccounts)
      .where(eq(ledgerAccounts.id, deposit.memberAccountId));
    expect(platform).toBeDefined();
    const transactionId = randomUUID();
    const identity = {
      assetCode: member.assetCode, tokenDecimals: member.tokenDecimals,
      network: member.network, tokenContract: member.tokenContract,
    };
    await db.transaction(async (tx) => {
      await tx.insert(ledgerTransactions).values({
        id: transactionId, eventType: "MANUAL_ADJUSTMENT", idempotencyKey: randomUUID(),
        sourceType: "manual_adjustment", sourceId: randomUUID(), reason: "Synthetic accounting adjustment",
        createdBy: deposit.userId, verifiedBy: deposit.userId, verifiedAt: new Date(),
        createdAt: new Date("2025-01-02T03:04:05.000Z"),
      });
      await tx.insert(ledgerPostings).values([
        { id: randomUUID(), transactionId, accountId: platform.id, direction: "DEBIT", amountBaseUnits: "9000", createdAt: new Date("2025-01-03T03:04:05.000Z"), ...identity },
        { id: randomUUID(), transactionId, accountId: member.id, direction: "CREDIT", amountBaseUnits: "9000", createdAt: new Date("2025-01-03T03:04:05.000Z"), ...identity },
      ]);
    });
    const input = { transactionId, actorUserId: deposit.userId, reason: "Synthetic correction reason" };
    vi.stubEnv("FINANCIAL_LEDGER_WRITES_ENABLED", "true");
    try {
      const reversed = await reverseManualAdjustment(input, appDb);
      expect(reversed.result).toBe("REVERSED");
      const duplicate = await reverseManualAdjustment(input, appDb);
      expect(duplicate).toEqual({ result: "DUPLICATE", transactionId: reversed.transactionId });
      const postings = await db.select().from(ledgerPostings).where(eq(ledgerPostings.transactionId, reversed.transactionId));
      expect(postings.map((posting) => [posting.accountId, posting.direction, posting.amountBaseUnits]).sort())
        .toEqual([[platform.id, "CREDIT", "9000"], [member.id, "DEBIT", "9000"]].sort());
      const audits = await db.select().from(auditLogs).where(eq(auditLogs.targetId, reversed.transactionId));
      expect(audits.map((audit) => audit.action)).toEqual(["MANUAL_LEDGER_ADJUSTMENT_REVERSED"]);
      const otherMember = await createVerifiedDepositEvent({});
      const memberPostings = await getMemberLedgerPostings(deposit.userId, appDb);
      expect(memberPostings.filter((posting) => posting.transactionId === deposit.transactionId))
        .toMatchObject([{ direction: "CREDIT", amountBaseUnits: "1000000", originalTransactionId: null }]);
      expect(memberPostings.find((posting) => posting.transactionId === transactionId))
        .toMatchObject({
          transactionCreatedAt: new Date("2025-01-02T03:04:05.000Z"),
          createdAt: new Date("2025-01-03T03:04:05.000Z"),
        });
      expect(memberPostings.filter((posting) => posting.transactionId === reversed.transactionId))
        .toMatchObject([{ direction: "DEBIT", amountBaseUnits: "9000", originalTransactionId: transactionId }]);
      expect(memberPostings.some((posting) => posting.transactionId === otherMember.transactionId)).toBe(false);
      expect((await getMemberLedgerPostings(otherMember.userId, appDb)).some((posting) => posting.transactionId === reversed.transactionId)).toBe(false);
      expect(await getMemberLedgerPostings(randomUUID(), appDb)).toEqual([]);
      await expect(reverseManualAdjustment({ ...input, transactionId: deposit.transactionId }, appDb))
        .rejects.toThrow("Only manual adjustments");
      await expect(db.insert(ledgerPostings).values([
        { id: randomUUID(), transactionId, accountId: platform.id, direction: "DEBIT", amountBaseUnits: "1", ...identity },
        { id: randomUUID(), transactionId, accountId: member.id, direction: "CREDIT", amountBaseUnits: "1", ...identity },
      ])).rejects.toThrow();
      const anotherAdjustmentId = randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(ledgerTransactions).values({
          id: anotherAdjustmentId, eventType: "MANUAL_ADJUSTMENT", idempotencyKey: randomUUID(),
          sourceType: "manual_adjustment", sourceId: randomUUID(), reason: "Synthetic adjustment",
          createdBy: deposit.userId, verifiedBy: deposit.userId, verifiedAt: new Date(),
        });
        await tx.insert(ledgerPostings).values([
          { id: randomUUID(), transactionId: anotherAdjustmentId, accountId: platform.id, direction: "DEBIT", amountBaseUnits: "5", ...identity },
          { id: randomUUID(), transactionId: anotherAdjustmentId, accountId: member.id, direction: "CREDIT", amountBaseUnits: "5", ...identity },
        ]);
      });
      await expect(db.transaction(async (tx) => {
        const forgedId = randomUUID();
        await tx.insert(ledgerTransactions).values({
          id: forgedId, eventType: "REVERSAL", idempotencyKey: randomUUID(),
          sourceType: "ledger_transaction", sourceId: anotherAdjustmentId, reason: "Synthetic malformed reversal",
          createdBy: deposit.userId, verifiedBy: deposit.userId, verifiedAt: new Date(),
        });
        await tx.insert(ledgerPostings).values([
          { id: randomUUID(), transactionId: forgedId, accountId: platform.id, direction: "DEBIT", amountBaseUnits: "5", ...identity },
          { id: randomUUID(), transactionId: forgedId, accountId: member.id, direction: "CREDIT", amountBaseUnits: "5", ...identity },
        ]);
      })).rejects.toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("posts eligible crowdfunding deposits exactly once and leaves ineligible records unposted", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const userId = randomUUID();
    const adminId = await createSyntheticAdmin();
    await db.insert(users).values({
      id: userId, name: "Synthetic contributor", email: `${userId}@example.invalid`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    });
    const ids = Array.from({ length: 4 }, () => randomUUID());
    await db.insert(depositRecords).values(ids.map((id, index) => ({
      id, userId, amountBaseUnits: ["499999999", "500000000", "5000000001", "500000000"][index],
      assetCode: "USDT", tokenDecimals: 6, network: "synthetic-network",
      tokenContract: "synthetic-contract", transactionHash: `synthetic-${id}`,
      senderAddress: "synthetic-sender", receiverAddress: "synthetic-receiver",
      status: index === 3 ? "PENDING" as const : "CONFIRMED" as const,
    })));
    const post = (depositRecordId: string) => postConfirmedDeposit({
      depositRecordId, phase: "CROWDFUNDING", actorUserId: adminId,
      reason: "Synthetic contribution posting",
    }, appDb);
    vi.stubEnv("FINANCIAL_LEDGER_WRITES_ENABLED", "true");
    try {
      await expect(post(ids[0])).rejects.toThrow("500 to 5000 USDT");
      await expect(post(ids[2])).rejects.toThrow("500 to 5000 USDT");
      await expect(post(ids[3])).rejects.toThrow("Only independently confirmed deposits");
      expect((await post(ids[1])).result).toBe("POSTED");
      expect((await post(ids[1])).result).toBe("DUPLICATE");
      await expect(postConfirmedDeposit({
        depositRecordId: ids[1], phase: "FOUNDING", actorUserId: adminId, reason: "Synthetic phase conflict",
      }, appDb)).rejects.toThrow("different phase");
      await expect(postConfirmedDeposit({
        depositRecordId: ids[1], phase: "CROWDFUNDING", actorUserId: userId, reason: "Synthetic unauthorized request",
      }, appDb)).rejects.toThrow("Active administrator required.");
      const accounts = await db.select().from(investmentAccounts)
        .where(eq(investmentAccounts.userId, userId));
      expect(accounts).toHaveLength(1);
      expect(accounts[0].principalBaseUnits).toBe("500000000");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("allocates only an approved applicant with a qualifying confirmed contribution", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const event = await createVerifiedDepositEvent({ sourceAmount: "2000000000" });
    const adminId = await createSyntheticAdmin();
    const second = await createVerifiedDepositEvent({ userId: event.userId, sourceAmount: "1000000000" });
    await requestFoundingApplication(event.userId, appDb);
    const [application] = await db.select().from(foundingApplications)
      .where(eq(foundingApplications.userId, event.userId));
    const input = {
      applicationId: application.id,
      actorUserId: adminId,
      reason: "Synthetic allocation test",
    };
    vi.stubEnv("FOUNDING_ALLOCATIONS_ENABLED", "false");
    vi.stubEnv("FINANCIAL_LEDGER_WRITES_ENABLED", "true");
    try {
      expect(await allocateFoundingApplication(input, appDb)).toBe("DISABLED");
      vi.stubEnv("FOUNDING_ALLOCATIONS_ENABLED", "true");
      expect(await allocateFoundingApplication({ ...input, actorUserId: event.userId }, appDb)).toBe("FORBIDDEN");
      expect(await allocateFoundingApplication(input, appDb)).toBe("KYC_REQUIRED");
      await db.update(users).set({ kycStatus: "APPROVED" }).where(eq(users.id, event.userId));
      expect(await allocateFoundingApplication(input, appDb)).toBe("KYC_REQUIRED");
      await db.insert(kycSubmissions).values({
        id: randomUUID(), userId: event.userId, status: "APPROVED",
        reviewedAt: new Date(), reviewedBy: event.userId,
      });
      expect(await allocateFoundingApplication(input, appDb)).toBe("ALLOCATED");
      const allocated = await getFoundingApplication(event.userId, appDb);
      expect(allocated?.status).toBe("ALLOCATED");
      expect(allocated?.slot).toBe(1);
      const links = await db.select().from(foundingAllocationContributions)
        .where(eq(foundingAllocationContributions.applicationId, application.id));
      expect(links.map((link) => link.investmentAccountId).sort())
        .toEqual([event.investmentAccountId, second.investmentAccountId].sort());
      await expect(db.delete(foundingAllocationContributions)
        .where(eq(foundingAllocationContributions.id, links[0].id))).rejects.toThrow();
      await expect(db.update(foundingApplications).set({ status: "WITHDRAWN", slot: null, investmentAccountId: null })
        .where(eq(foundingApplications.id, application.id))).rejects.toThrow();
      expect(await allocateFoundingApplication(input, appDb)).toBe("NOT_REQUESTED");
      expect(await withdrawFoundingApplication(event.userId, appDb)).toBe("NOT_REQUESTED");
      expect(await rejectFoundingApplication(input, appDb)).toBe("NOT_REQUESTED");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("rejects founding applications without allocating slots", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const userId = randomUUID();
    const adminId = await createSyntheticAdmin();
    await db.insert(users).values({
      id: userId, name: "Synthetic applicant", email: `${userId}@example.invalid`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    });

    await requestFoundingApplication(userId, appDb);
    const [application] = await db.select().from(foundingApplications).where(eq(foundingApplications.userId, userId));
    const input = { applicationId: application.id, actorUserId: adminId, reason: "Synthetic review decision" };
    expect(await rejectFoundingApplication({ ...input, actorUserId: userId }, appDb)).toBe("FORBIDDEN");
    expect(await rejectFoundingApplication(input, appDb)).toBe("REJECTED");
    expect(await rejectFoundingApplication(input, appDb)).toBe("NOT_REQUESTED");
    expect(await getFoundingApplication(userId, appDb)).toMatchObject({ status: "REJECTED", slot: null });
  });

  it("does not allow inactive accounts to request or withdraw a founding application", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const userId = randomUUID();
    await db.insert(users).values({
      id: userId, name: "Synthetic applicant", email: `${userId}@example.invalid`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
      accountStatus: "SUSPENDED",
    });
    expect(await requestFoundingApplication(userId, appDb)).toBe("ACCOUNT_INACTIVE");
    expect(await getFoundingApplication(userId, appDb)).toBeNull();
    await db.update(users).set({ accountStatus: "ACTIVE" }).where(eq(users.id, userId));
    expect(await requestFoundingApplication(userId, appDb)).toBe("REQUESTED");
    await db.update(users).set({ accountStatus: "SUSPENDED" }).where(eq(users.id, userId));
    expect(await withdrawFoundingApplication(userId, appDb)).toBe("ACCOUNT_INACTIVE");
    expect(await getFoundingApplication(userId, appDb)).toMatchObject({ status: "REQUESTED", slot: null });
  });

  it("makes applications beyond the first 100 accessible with their audit history", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const applicants = Array.from({ length: 101 }, () => ({
      userId: randomUUID(), applicationId: randomUUID(),
    }));
    await db.insert(users).values(applicants.map(({ userId }) => ({
      id: userId, name: "Pagination fixture", email: `${userId}@example.invalid`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    })));
    await db.insert(foundingApplications).values(applicants.map(({ userId, applicationId }) => ({
      id: applicationId, userId, createdAt: new Date("2099-01-01T00:00:00Z"),
      updatedAt: new Date("2099-01-01T00:00:00Z"),
    })));
    const oldestId = applicants.map(({ applicationId }) => applicationId).sort()[0];
    await db.insert(auditLogs).values({
      id: randomUUID(), actorUserId: applicants.find((item) => item.applicationId === oldestId)!.userId,
      action: "FOUNDING_APPLICATION_REQUESTED", targetType: "founding_application", targetId: oldestId,
    });
    const first = await getAdminFoundingApplications(1, appDb);
    const second = await getAdminFoundingApplications(2, appDb);
    expect(first.applications).toHaveLength(100);
    expect(first.hasNextPage).toBe(true);
    expect(first.applications.some((application) => application.id === oldestId)).toBe(false);
    expect(second.applications.find((application) => application.id === oldestId)?.history)
      .toMatchObject([{ action: "FOUNDING_APPLICATION_REQUESTED" }]);
    await expect(getAdminFoundingApplications(0, appDb)).rejects.toThrow("Invalid page.");
  });

  it("does not allocate below the founding minimum and enforces slot bounds in the database", async () => {
    const appDb = db as unknown as ReturnType<typeof getDb>;
    const event = await createVerifiedDepositEvent({ sourceAmount: "2999999999" });
    const adminId = await createSyntheticAdmin();
    await requestFoundingApplication(event.userId, appDb);
    await db.update(users).set({ kycStatus: "APPROVED" }).where(eq(users.id, event.userId));
    await db.insert(kycSubmissions).values({
      id: randomUUID(), userId: event.userId, status: "APPROVED",
      reviewedAt: new Date(), reviewedBy: event.userId,
    });
    const [application] = await db.select().from(foundingApplications)
      .where(eq(foundingApplications.userId, event.userId));
    const [investment] = await db.select().from(investmentAccounts)
      .where(eq(investmentAccounts.sourceTransactionId, event.transactionId));
    vi.stubEnv("FOUNDING_ALLOCATIONS_ENABLED", "true");
    vi.stubEnv("FINANCIAL_LEDGER_WRITES_ENABLED", "true");
    try {
      expect(await allocateFoundingApplication({
        applicationId: application.id, actorUserId: adminId, reason: "Synthetic below minimum",
      }, appDb)).toBe("CONTRIBUTION_REQUIRED");
      await expect(db.update(foundingApplications)
        .set({ status: "ALLOCATED", slot: 101, investmentAccountId: investment.id })
        .where(eq(foundingApplications.id, application.id))).rejects.toThrow();
      await expect(db.update(foundingApplications)
        .set({ status: "ALLOCATED", slot: null, investmentAccountId: investment.id })
        .where(eq(foundingApplications.id, application.id))).rejects.toThrow();
      await expect(db.update(foundingApplications)
        .set({ status: "ALLOCATED", slot: 2, investmentAccountId: investment.id })
        .where(eq(foundingApplications.id, application.id))).rejects.toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("shows only recorded placements in the member's binary subtree", async () => {
    const root = randomUUID();
    const left = randomUUID();
    const right = randomUUID();
    const grandchild = randomUUID();
    const outsider = randomUUID();
    const rollback = new Error("rollback synthetic tree");
    try {
      await db.transaction(async (tx) => {
        await tx.insert(users).values([root, left, right, grandchild, outsider].map((id) => ({
          id, name: id, email: `tree-${id}@example.invalid`,
          referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
        })));
        await tx.insert(businessRules).values({
          id: "binary-income", label: "Synthetic only", value: "test",
          status: "CONFIRMED", sortOrder: 1,
        });
        await tx.update(binaryTreeSettings).set({ placementEnabled: true })
          .where(eq(binaryTreeSettings.id, "default"));
        await tx.insert(binaryPlacements).values([
          { id: randomUUID(), userId: left, sponsorUserId: root, parentUserId: root, leg: "LEFT", createdBy: root },
          { id: randomUUID(), userId: right, sponsorUserId: root, parentUserId: root, leg: "RIGHT", createdBy: root },
          { id: randomUUID(), userId: grandchild, sponsorUserId: left, parentUserId: left, leg: "RIGHT", createdBy: root },
        ]);
        const team = await getMemberBinaryTeam(root, tx as unknown as ReturnType<typeof getDb>);
        expect(team.members).toHaveLength(3);
        expect(team.members.find((member) => member.id === grandchild)).toMatchObject({
          parentName: left, rootLeg: "LEFT", leg: "RIGHT", depth: 2,
        });
        expect(team.members.some((member) => member.id === outsider)).toBe(false);
        const otherTeam = await getMemberBinaryTeam(right, tx as unknown as ReturnType<typeof getDb>);
        expect(otherTeam.members).toHaveLength(0);
        const descendants = Array.from({ length: 105 }, () => randomUUID());
        await tx.insert(users).values(descendants.map((id) => ({
          id, name: id, email: `tree-${id}@example.invalid`,
          referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
        })));
        await tx.insert(binaryPlacements).values(descendants.map((id, index) => ({
          id: randomUUID(), userId: id, sponsorUserId: root,
          parentUserId: index < 2 ? grandchild : descendants[Math.floor((index - 2) / 2)],
          leg: index % 2 === 0 ? "LEFT" as const : "RIGHT" as const,
          createdBy: root, createdAt: new Date("2099-01-01T00:00:00Z"),
        })));
        const firstPage = await getMemberBinaryTeam(root, tx as unknown as ReturnType<typeof getDb>);
        const latePlacementId = randomUUID();
        await tx.insert(users).values({
          id: latePlacementId, name: latePlacementId, email: `tree-${latePlacementId}@example.invalid`,
          referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
        });
        await tx.insert(binaryPlacements).values({
          id: randomUUID(), userId: latePlacementId, sponsorUserId: root,
          parentUserId: descendants[51], leg: "RIGHT", createdBy: root,
          createdAt: new Date("2100-01-01T00:00:00Z"),
        });
        const secondPage = await getMemberBinaryTeam(root, tx as unknown as ReturnType<typeof getDb>, firstPage.nextCursor);
        expect(firstPage.members).toHaveLength(100);
        expect(firstPage.nextCursor).toBeTruthy();
        expect(secondPage.members).toHaveLength(8);
        expect(secondPage.nextCursor).toBeNull();
        expect(secondPage.members.some((member) => member.id === latePlacementId)).toBe(false);
        expect(new Set([...firstPage.members, ...secondPage.members].map((member) => member.id)).size).toBe(108);
        expect(await getMemberBinaryTeam(right, tx as unknown as ReturnType<typeof getDb>, "invalid", "previous"))
          .toMatchObject({ members: [], previousCursor: null, nextCursor: null });
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  });

  it("records idempotent founding applications and audited member withdrawals", async () => {
    const userId = randomUUID();
    const otherId = randomUUID();
    await db.insert(users).values([userId, otherId].map((id) => ({
      id,
      name: "Synthetic Applicant",
      email: `founding-${id}@example.invalid`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    })));
    const appDb = db as unknown as ReturnType<typeof getDb>;
    expect(await requestFoundingApplication(userId, appDb)).toBe("REQUESTED");
    expect(await requestFoundingApplication(userId, appDb)).toBe("UNCHANGED");
    expect(await getFoundingApplication(otherId, appDb)).toBeNull();
    expect(await withdrawFoundingApplication(otherId, appDb)).toBe("NOT_REQUESTED");
    expect((await getFoundingApplication(userId, appDb))?.status).toBe("REQUESTED");
    expect(await withdrawFoundingApplication(userId, appDb)).toBe("WITHDRAWN");
    expect(await withdrawFoundingApplication(userId, appDb)).toBe("NOT_REQUESTED");
    expect(await requestFoundingApplication(userId, appDb)).toBe("REQUESTED");
    expect((await getFoundingApplication(userId, appDb))?.status).toBe("REQUESTED");
    const events = await db.select({ action: auditLogs.action })
      .from(auditLogs).where(eq(auditLogs.actorUserId, userId));
    expect(events.map((event) => event.action).sort()).toEqual([
      "FOUNDING_APPLICATION_REQUESTED",
      "FOUNDING_APPLICATION_REQUESTED",
      "FOUNDING_APPLICATION_WITHDRAWN",
    ]);
  });

  it("summarizes all of a member's ledger records without including other members", async () => {
    const memberId = randomUUID();
    const otherId = randomUUID();
    await db.insert(users).values([memberId, otherId].map((id) => ({
      id,
      name: "Synthetic Ledger Member",
      email: `ledger-summary-${id}@example.invalid`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    })));
    const identity = {
      assetCode: "USDT",
      tokenDecimals: 6,
      network: "synthetic-network",
      tokenContract: "synthetic-contract",
    };
    await db.insert(financialLedgerEntries).values([
      ...Array.from({ length: 205 }, () => {
        const id = randomUUID();
        return {
          ...identity, id, idempotencyKey: id, userId: memberId,
          entryType: "DEPOSIT" as const, status: "VERIFIED" as const,
          amountBaseUnits: "1000000",
        };
      }),
      {
        ...identity, id: randomUUID(), idempotencyKey: randomUUID(), userId: otherId,
        entryType: "DEPOSIT", status: "VERIFIED", amountBaseUnits: "9000000",
      },
      {
        ...identity, id: randomUUID(), idempotencyKey: randomUUID(), userId: memberId,
        entryType: "RETURN", status: "PENDING", amountBaseUnits: "123",
      },
    ]);
    const result = await getLedgerSummaries(memberId, db as unknown as ReturnType<typeof getDb>);
    expect(result).toHaveLength(1);
    expect(result[0].principalBaseUnits).toBe(205_000_000n);
    expect(result[0].pendingReturnsBaseUnits).toBe(123n);
  });

  it("attributes a signup to a valid referral code and rejects invalid codes", async () => {
    vi.stubEnv("USOTA_FINANCIAL_PORTAL_ENABLED", "true");
    const sponsorId = randomUUID();
    const code = randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase();
    await db.insert(users).values({
      id: sponsorId,
      name: "Synthetic Sponsor",
      email: `sponsor-${sponsorId}@example.invalid`,
      referralCode: code,
    });
    const signup = (referral: string) => requestAuth(
      "/sign-up/email",
      "POST",
      {
        name: "Synthetic Referred Member",
        email: `referral-${randomUUID()}@example.invalid`,
        password: `Synthetic-${randomUUID()}!`,
        phone: "+15555550199",
      },
      undefined,
      { "x-usota-referral-code": referral },
    );
    try {
      const response = await signup(code);
      expect(response.status).toBe(200);
      const { user } = await response.json() as { user: { id: string } };
      const [stored] = await db.select({ referredById: users.referredById })
        .from(users).where(eq(users.id, user.id));
      expect(stored.referredById).toBe(sponsorId);
      expect((await signup("NOT-A-VALID-CODE")).status).toBe(400);
      expect((await signup("00000000000000000000")).status).toBe(400);
      await db.delete(rateLimit);
      vi.stubEnv("USOTA_FINANCIAL_PORTAL_ENABLED", "false");
      const disabled = await signup(code);
      expect(disabled.status).toBe(200);
      const disabledUser = await disabled.json() as { user: { id: string } };
      const [unattributed] = await db.select({ referredById: users.referredById })
        .from(users).where(eq(users.id, disabledUser.user.id));
      expect(unattributed.referredById).toBeNull();
    } finally {
      vi.unstubAllEnvs();
      await db.delete(rateLimit);
    }
  });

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
