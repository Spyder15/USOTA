import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("@/server/verification-providers", () => ({
  isDepositVerificationAvailable: () => true,
  isDepositEvidenceWorkflowReady: () => true,
  isKycVerificationAvailable: () => true,
  isKycEvidenceWorkflowReady: () => true,
}));
import { allocateFoundingApplication } from "@/server/founding-applications";
import { postConfirmedDeposit, reverseManualAdjustment } from "@/server/ledger";
import { requestRetopup, transitionRetopupRequest } from "@/server/retopup";
import { createMonthlyRoiDraft, getMonthlyRoiClosings, updateMonthlyRoiInput } from "@/server/monthly-roi";
import { submitKycIdentity } from "@/server/kyc-identity";
import { reviewDeposit } from "@/server/deposit-records";
import * as schema from "./schema";

const connectionString = process.env.USOTA_ISOLATED_FOUNDING_TEST_URL;
if (connectionString) {
  const url = new URL(connectionString);
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname) ||
      url.pathname !== "/usota_founding_test" || url.searchParams.has("host")) {
    throw new Error("Founding concurrency test requires the disposable loopback usota_founding_test database.");
  }
}

describe.skipIf(!connectionString)("founding allocation concurrency with PostgreSQL", () => {
  const pool = connectionString ? new Pool({ connectionString, max: 20 }) : null;
  const db = pool ? drizzle(pool, { schema }) : null;
  afterAll(async () => {
    vi.unstubAllEnvs();
    await pool?.end();
  });

  it("serializes repeated deposit reviews without creating duplicate audit events", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const memberId = randomUUID();
    const adminId = randomUUID();
    const depositId = randomUUID();
    await db.insert(schema.users).values([memberId, adminId].map((id) => ({
      id, name: "Synthetic Review Actor", email: `${id}@example.invalid`, role: id === adminId ? "admin" : "user",
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    })));
    await db.insert(schema.depositRecords).values({
      id: depositId, userId: memberId, amountBaseUnits: "600000000", tokenDecimals: 6, status: "PENDING",
    });
    const results = await Promise.all(Array.from({ length: 16 }, () => reviewDeposit({
      recordId: depositId, actorUserId: adminId, status: "UNDER_REVIEW",
    }, db)));
    expect(results.filter((result) => result === "UPDATED")).toHaveLength(1);
    expect(results.filter((result) => result === "DUPLICATE")).toHaveLength(15);
    expect(await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.targetId, depositId))).toHaveLength(1);
    const conflicting = await Promise.all(["CONFLICT", "OTHER"].map((reason) => reviewDeposit({
      recordId: depositId, actorUserId: adminId, status: "FAILED",
      reason: reason as "CONFLICT" | "OTHER",
    }, db)));
    expect(conflicting.sort()).toEqual(["CONFLICT", "UPDATED"]);
    expect(await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.targetId, depositId))).toHaveLength(2);
    expect(await db.select().from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.sourceId, depositId))).toHaveLength(0);
  }, 120_000);

  it("creates only one encrypted KYC submission for concurrent requests", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const userId = randomUUID();
    await db.insert(schema.users).values({
      id: userId, name: "Synthetic Member", email: `${userId}@example.invalid`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    });
    vi.stubEnv("KYC_PASSPORT_COLLECTION_ENABLED", "true");
    vi.stubEnv("KYC_PRIVACY_APPROVED", "true");
    vi.stubEnv("KYC_COMPLIANCE_APPROVED", "true");
    vi.stubEnv("KYC_IDENTITY_ENCRYPTION_KEY", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");
    try {
      const details = { fullName: "Synthetic Member", email: "synthetic@example.invalid", phone: "+15555550199", passportNumber: "SYNTHETIC-123" };
      const results = await Promise.all(Array.from({ length: 10 }, () => submitKycIdentity(userId, details, db)));
      expect(results.filter((result) => result === "SUBMITTED")).toHaveLength(1);
      expect(results.filter((result) => result === "DUPLICATE")).toHaveLength(9);
      const submissions = await db.select().from(schema.kycSubmissions).where(eq(schema.kycSubmissions.userId, userId));
      expect(submissions).toHaveLength(1);
      expect(await db.select().from(schema.kycIdentityDetails).where(eq(schema.kycIdentityDetails.submissionId, submissions[0].id))).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
    }
  }, 120_000);

  it("allocates at most 100 of 101 concurrently eligible applications", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const identity = {
      assetCode: "USDT", tokenDecimals: 6,
      network: "synthetic-network", tokenContract: "synthetic-contract",
    };
    const platformId = randomUUID();
    const adminId = randomUUID();
    const members = Array.from({ length: 101 }, () => ({
      userId: randomUUID(), depositId: randomUUID(), transactionId: randomUUID(),
      accountId: randomUUID(), investmentId: randomUUID(), applicationId: randomUUID(),
    }));
    await db.transaction(async (tx) => {
      await tx.insert(schema.users).values({
        id: adminId, name: "Synthetic Admin", role: "admin", email: `${adminId}@example.invalid`,
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
      });
      await tx.insert(schema.users).values(members.map((member) => ({
        id: member.userId, name: "Synthetic Member", email: `${member.userId}@example.invalid`,
        referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
        kycStatus: "APPROVED" as const,
      })));
      await tx.insert(schema.kycSubmissions).values(members.map((member) => ({
        id: randomUUID(), userId: member.userId, status: "APPROVED" as const,
        reviewedAt: new Date(), reviewedBy: member.userId,
      })));
      await tx.insert(schema.depositRecords).values(members.map((member) => ({
        id: member.depositId, userId: member.userId, amountBaseUnits: "3000000000",
        ...identity, transactionHash: `synthetic-${member.depositId}`,
        senderAddress: "synthetic-sender", receiverAddress: "synthetic-receiver",
        status: "CONFIRMED" as const,
      })));
      await tx.insert(schema.ledgerTransactions).values(members.map((member) => ({
        id: member.transactionId, eventType: "VERIFIED_DEPOSIT" as const,
        idempotencyKey: `synthetic:${member.depositId}`, sourceType: "deposit_record",
        sourceId: member.depositId, reason: "Synthetic test contribution",
        createdBy: member.userId, verifiedBy: member.userId, verifiedAt: new Date(),
      })));
      await tx.insert(schema.ledgerAccounts).values([
        { id: platformId, code: `platform:${platformId}`, label: "Synthetic custody", accountType: "ASSET", ...identity },
        ...members.map((member) => ({
          id: member.accountId, code: `member:${member.accountId}`, label: "Synthetic principal",
          accountType: "LIABILITY" as const, ownerUserId: member.userId, ...identity,
        })),
      ]);
      await tx.insert(schema.ledgerPostings).values(members.flatMap((member) => [
        { id: randomUUID(), transactionId: member.transactionId, accountId: platformId, direction: "DEBIT" as const, amountBaseUnits: "3000000000", ...identity },
        { id: randomUUID(), transactionId: member.transactionId, accountId: member.accountId, direction: "CREDIT" as const, amountBaseUnits: "3000000000", ...identity },
      ]));
      await tx.insert(schema.investmentAccounts).values(members.map((member) => ({
        id: member.investmentId, userId: member.userId, phase: "FOUNDING" as const,
        principalBaseUnits: "3000000000", sourceTransactionId: member.transactionId, ...identity,
      })));
      await tx.insert(schema.investmentAccountEvents).values(members.map((member) => ({
        id: randomUUID(), investmentAccountId: member.investmentId, action: "CREATED",
        status: "PENDING_RULES" as const, actorUserId: member.userId, reason: "Synthetic account creation",
      })));
      await tx.insert(schema.foundingApplications).values(members.map((member) => ({
        id: member.applicationId, userId: member.userId,
      })));
    });
    vi.stubEnv("FOUNDING_ALLOCATIONS_ENABLED", "true");
    vi.stubEnv("FINANCIAL_LEDGER_WRITES_ENABLED", "true");
    const results = await Promise.all(members.map((member) => allocateFoundingApplication({
      applicationId: member.applicationId, actorUserId: adminId,
      reason: "Synthetic concurrency test",
    }, db)));
    expect(results.filter((result) => result === "ALLOCATED")).toHaveLength(100);
    expect(results.filter((result) => result === "FULL")).toHaveLength(1);
    const applications = await db.select().from(schema.foundingApplications);
    expect(new Set(applications.filter((application) => application.status === "ALLOCATED").map((application) => application.slot)).size).toBe(100);
    const allocated = applications.find((application) => application.status === "ALLOCATED");
    if (!allocated) throw new Error("Synthetic allocation missing.");
    const retries = await Promise.all(Array.from({ length: 12 }, () => allocateFoundingApplication({
      applicationId: allocated.id, actorUserId: adminId, reason: "Synthetic concurrency test",
    }, db)));
    expect(retries.every((result) => result === "NOT_REQUESTED")).toBe(true);
    expect(await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.targetId, allocated.id))).toHaveLength(1);
    expect(await db.select().from(schema.foundingAllocationContributions)
      .where(eq(schema.foundingAllocationContributions.applicationId, allocated.id))).toHaveLength(1);
  }, 120_000);

  it("rolls back a failed synthetic posting and posts once under concurrent retries", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const memberId = randomUUID();
    const adminId = randomUUID();
    const depositId = randomUUID();
    await db.insert(schema.users).values([memberId, adminId].map((id) => ({
      id, name: "Synthetic Posting Actor", email: `${id}@example.invalid`, role: id === adminId ? "admin" : "user",
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    })));
    await db.insert(schema.depositRecords).values({
      id: depositId, userId: memberId, amountBaseUnits: "500000000", assetCode: "USDT",
      tokenDecimals: 6, network: "synthetic-network", tokenContract: "synthetic-contract",
      transactionHash: `synthetic-${depositId}`, senderAddress: "synthetic-sender",
      receiverAddress: "synthetic-receiver", status: "CONFIRMED",
    });
    vi.stubEnv("FINANCIAL_LEDGER_WRITES_ENABLED", "true");
    try {
      const input = { depositRecordId: depositId, phase: "CROWDFUNDING" as const, actorUserId: adminId, reason: "Synthetic posting test" };
      await expect(postConfirmedDeposit({ ...input, actorUserId: memberId }, db)).rejects.toThrow("Active administrator required.");
      await expect(postConfirmedDeposit({ ...input, reason: "short" }, db)).rejects.toThrow();
      expect(await db.select().from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.sourceId, depositId))).toHaveLength(0);
      const results = await Promise.all(Array.from({ length: 16 }, () => postConfirmedDeposit(input, db)));
      const posted = results.filter((result) => result.result === "POSTED");
      expect(posted).toHaveLength(1);
      expect(results.filter((result) => result.result === "DUPLICATE")).toHaveLength(15);
      const transactionId = posted[0].transactionId!;
      const postings = await db.select().from(schema.ledgerPostings).where(eq(schema.ledgerPostings.transactionId, transactionId));
      expect(postings.map((posting) => [posting.direction, posting.amountBaseUnits]).sort())
        .toEqual([["CREDIT", "500000000"], ["DEBIT", "500000000"]]);
      expect(await db.select().from(schema.investmentAccounts).where(eq(schema.investmentAccounts.sourceTransactionId, transactionId))).toHaveLength(1);
      expect(await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.targetId, transactionId))).toHaveLength(1);
      await expect(postConfirmedDeposit({ ...input, phase: "FOUNDING" }, db)).rejects.toThrow("different phase");
    } finally {
      vi.unstubAllEnvs();
    }
  }, 120_000);

  it("creates only one reversal under concurrent requests", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const identity = {
      assetCode: "USDT", tokenDecimals: 6,
      network: "synthetic-network", tokenContract: "synthetic-contract",
    };
    const debitId = randomUUID();
    const creditId = randomUUID();
    const transactionId = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(schema.ledgerAccounts).values([
        { id: debitId, code: `debit:${debitId}`, label: "Synthetic debit", accountType: "ASSET", ...identity },
        { id: creditId, code: `credit:${creditId}`, label: "Synthetic credit", accountType: "LIABILITY", ...identity },
      ]);
      await tx.insert(schema.ledgerTransactions).values({
        id: transactionId, eventType: "MANUAL_ADJUSTMENT", idempotencyKey: randomUUID(),
        sourceType: "manual_adjustment", sourceId: randomUUID(), reason: "Synthetic adjustment",
        createdBy: "synthetic-actor", verifiedBy: "synthetic-actor", verifiedAt: new Date(),
      });
      await tx.insert(schema.ledgerPostings).values([
        { id: randomUUID(), transactionId, accountId: debitId, direction: "DEBIT", amountBaseUnits: "100", ...identity },
        { id: randomUUID(), transactionId, accountId: creditId, direction: "CREDIT", amountBaseUnits: "100", ...identity },
      ]);
    });
    vi.stubEnv("FINANCIAL_LEDGER_WRITES_ENABLED", "true");
    if (!pool) throw new Error("Isolated test pool is unavailable.");
    const writer = await pool.connect();
    let finishedWhileOriginalLocked = false;
    let completedBeforeCommit = false;
    let requests: Promise<Awaited<ReturnType<typeof reverseManualAdjustment>>[]>;
    try {
      await writer.query("BEGIN");
      await writer.query(
        `INSERT INTO ledger_postings (id, transaction_id, account_id, direction, amount_base_units, asset_code, token_decimals, network, token_contract)
         VALUES ($1, $2, $3, 'DEBIT', '1', 'USDT', 6, 'synthetic-network', 'synthetic-contract'),
                ($4, $2, $5, 'CREDIT', '1', 'USDT', 6, 'synthetic-network', 'synthetic-contract')`,
        [randomUUID(), transactionId, debitId, randomUUID(), creditId],
      );
      requests = Promise.all(Array.from({ length: 16 }, () =>
        reverseManualAdjustment({
          transactionId, actorUserId: "synthetic-actor", reason: "Synthetic reversal test",
        }, db),
      ));
      void requests.then(() => { finishedWhileOriginalLocked = true; }, () => {});
      await new Promise((resolve) => setTimeout(resolve, 100));
      completedBeforeCommit = finishedWhileOriginalLocked;
      await writer.query("COMMIT");
    } finally {
      await writer.query("ROLLBACK");
      writer.release();
    }
    const results = await requests;
    expect(completedBeforeCommit).toBe(false);
    expect(results.filter((result) => result.result === "REVERSED")).toHaveLength(1);
    expect(results.filter((result) => result.result === "DUPLICATE")).toHaveLength(15);
    expect(new Set(results.map((result) => result.transactionId)).size).toBe(1);
    const reversedPostings = await db.select().from(schema.ledgerPostings)
      .where(eq(schema.ledgerPostings.transactionId, results[0].transactionId));
    expect(reversedPostings).toHaveLength(4);
  }, 120_000);

  it("records one re-top-up request and audit event under concurrent retries", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const userId = randomUUID();
    await db.insert(schema.users).values({
      id: userId, name: "Synthetic Member", email: `${userId}@example.invalid`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    });
    const input = { userId, amount: "500.01", idempotencyKey: randomUUID() };
    const results = await Promise.all(Array.from({ length: 16 }, () => requestRetopup(input, db)));
    expect(results.filter((result) => result.result === "REQUESTED")).toHaveLength(1);
    expect(results.filter((result) => result.result === "DUPLICATE")).toHaveLength(15);
    expect(new Set(results.map((result) => result.id)).size).toBe(1);
    expect(await db.select().from(schema.retopupRequests).where(eq(schema.retopupRequests.userId, userId))).toHaveLength(1);
    expect(await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.targetId, results[0].id))).toHaveLength(1);
    const conflictingKey = randomUUID();
    const competing = await Promise.allSettled([
      requestRetopup({ userId, amount: "500", idempotencyKey: conflictingKey }, db),
      requestRetopup({ userId, amount: "501", idempotencyKey: conflictingKey }, db),
    ]);
    expect(competing.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(competing.filter((result) => result.status === "rejected")).toHaveLength(1);
    const rejected = competing.find((result) => result.status === "rejected");
    expect(rejected && rejected.status === "rejected" && String(rejected.reason)).toContain("different amount");
    const adminId = randomUUID();
    await db.insert(schema.users).values({
      id: adminId, name: "Synthetic Admin", role: "admin", email: `${adminId}@example.invalid`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    });
    const review = { requestId: results[0].id, actorUserId: adminId, action: "REVIEW_STARTED" as const };
    const reviews = await Promise.all(Array.from({ length: 16 }, () => transitionRetopupRequest(review, db)));
    expect(reviews.filter((result) => result === "REVIEW_STARTED")).toHaveLength(1);
    expect(reviews.filter((result) => result === "DUPLICATE")).toHaveLength(15);
    expect(await db.select().from(schema.retopupRequestEvents).where(eq(schema.retopupRequestEvents.requestId, results[0].id))).toHaveLength(1);
    expect(await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.targetId, results[0].id))).toHaveLength(2);
  }, 120_000);

  it("creates and finalizes a monthly input only once under concurrent requests", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const adminId = randomUUID();
    await db.insert(schema.users).values({
      id: adminId, name: "Synthetic Admin", role: "admin", email: `${adminId}@example.invalid`,
      referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
    });
    const input = { period: "2031-07", inputKind: "PERCENT" as const, value: "1.25", reason: "Synthetic monthly input", actorUserId: adminId };
    const drafts = await Promise.all(Array.from({ length: 16 }, () => createMonthlyRoiDraft(input, db)));
    expect(drafts.filter((result) => result === "CREATED")).toHaveLength(1);
    expect(drafts.filter((result) => result === "DUPLICATE")).toHaveLength(15);
    const closing = (await getMonthlyRoiClosings(db, input.period))[0];
    if (!closing) throw new Error("Synthetic closing missing.");
    const finals = await Promise.all(Array.from({ length: 16 }, () => updateMonthlyRoiInput({
      closingId: closing.id, actorUserId: adminId, expectedRevision: 0,
      action: "FINALIZED", reason: "Synthetic finalization",
    }, db)));
    expect(finals.filter((result) => result === "FINALIZED")).toHaveLength(1);
    expect(finals.filter((result) => result === "STALE")).toHaveLength(15);
    expect(await db.select().from(schema.monthlyRoiEvents).where(eq(schema.monthlyRoiEvents.closingId, closing.id))).toHaveLength(1);
  }, 120_000);
});
