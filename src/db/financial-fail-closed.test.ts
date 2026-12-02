import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

const readiness = vi.hoisted(() => ({ deposit: false, kyc: false }));
vi.mock("@/server/verification-providers", () => ({
  isDepositVerificationAvailable: () => true,
  isDepositEvidenceWorkflowReady: () => readiness.deposit,
  isKycVerificationAvailable: () => true,
  isKycEvidenceWorkflowReady: () => readiness.kyc,
}));

import { allocateFoundingApplication } from "@/server/founding-applications";
import { postConfirmedDeposit } from "@/server/ledger";
import * as schema from "./schema";

const connectionString = process.env.USOTA_ISOLATED_FOUNDING_TEST_URL;
if (connectionString) {
  const url = new URL(connectionString);
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname) ||
      url.pathname !== "/usota_founding_test" || url.searchParams.has("host")) {
    throw new Error("Financial gate tests require the disposable loopback usota_founding_test database.");
  }
}

describe.skipIf(!connectionString)("financial evidence gates with PostgreSQL", () => {
  const pool = connectionString ? new Pool({ connectionString }) : null;
  const db = pool ? drizzle(pool, { schema }) : null;

  afterEach(() => {
    readiness.deposit = false;
    readiness.kyc = false;
    vi.unstubAllEnvs();
  });
  afterAll(async () => { await pool?.end(); });

  it("rejects concurrent posting and allocation of legacy confirmed records without evidence workflows", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const memberId = randomUUID();
    const adminId = randomUUID();
    const depositId = randomUUID();
    const applicationId = randomUUID();
    const transactionId = randomUUID();
    const investmentId = randomUUID();
    const identity = { assetCode: "USDT", tokenDecimals: 6, network: "synthetic-network", tokenContract: "synthetic-token" };
    await db.insert(schema.users).values([
      { id: memberId, name: "Synthetic Member", email: `${memberId}@example.invalid`, referralCode: randomUUID(), kycStatus: "APPROVED" },
      { id: adminId, name: "Synthetic Admin", email: `${adminId}@example.invalid`, referralCode: randomUUID(), role: "admin" },
    ]);
    await db.insert(schema.kycSubmissions).values({
      id: randomUUID(), userId: memberId, status: "APPROVED", reviewedAt: new Date(), reviewedBy: adminId,
    });
    await db.insert(schema.depositRecords).values({
      id: depositId, userId: memberId, amountBaseUnits: "3000000000", ...identity,
      transactionHash: `synthetic-${depositId}`, senderAddress: "synthetic-sender",
      receiverAddress: "synthetic-receiver", status: "CONFIRMED",
    });
    await db.insert(schema.foundingApplications).values({ id: applicationId, userId: memberId });
    vi.stubEnv("FINANCIAL_LEDGER_WRITES_ENABLED", "true");
    vi.stubEnv("FOUNDING_ALLOCATIONS_ENABLED", "true");
    const posting = { depositRecordId: depositId, phase: "FOUNDING" as const, actorUserId: adminId, reason: "Synthetic gate test" };
    const attempts = await Promise.allSettled(Array.from({ length: 12 }, () => postConfirmedDeposit(posting, db)));
    expect(attempts.every((result) => result.status === "rejected" &&
      String(result.reason).includes("Financial ledger writes are disabled."))).toBe(true);
    expect(await db.select().from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.sourceId, depositId))).toHaveLength(0);
    expect(await db.select().from(schema.investmentAccounts).where(eq(schema.investmentAccounts.userId, memberId))).toHaveLength(0);

    // Historical rows are synthetic fixtures, not independently authenticated evidence.
    const assetId = randomUUID();
    const liabilityId = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(schema.ledgerAccounts).values([
        { id: assetId, code: assetId, label: "Synthetic custody", accountType: "ASSET", ...identity },
        { id: liabilityId, code: liabilityId, label: "Synthetic principal", accountType: "LIABILITY", ownerUserId: memberId, ...identity },
      ]);
      await tx.insert(schema.ledgerTransactions).values({
        id: transactionId, eventType: "VERIFIED_DEPOSIT", idempotencyKey: `synthetic:${depositId}`,
        sourceType: "deposit_record", sourceId: depositId, reason: "Synthetic historical fixture",
        createdBy: adminId, verifiedBy: adminId, verifiedAt: new Date(),
      });
      await tx.insert(schema.ledgerPostings).values([
        { id: randomUUID(), transactionId, accountId: assetId, direction: "DEBIT", amountBaseUnits: "3000000000", ...identity },
        { id: randomUUID(), transactionId, accountId: liabilityId, direction: "CREDIT", amountBaseUnits: "3000000000", ...identity },
      ]);
      await tx.insert(schema.investmentAccounts).values({
        id: investmentId, userId: memberId, phase: "FOUNDING", principalBaseUnits: "3000000000",
        sourceTransactionId: transactionId, ...identity,
      });
      await tx.insert(schema.investmentAccountEvents).values({
        id: randomUUID(), investmentAccountId: investmentId, action: "CREATED",
        status: "PENDING_RULES", actorUserId: adminId, reason: "Synthetic historical fixture",
      });
    });
    const allocation = { applicationId, actorUserId: adminId, reason: "Synthetic gate test" };
    readiness.kyc = true;
    const blockedDeposit = await Promise.all(Array.from({ length: 12 }, () => allocateFoundingApplication(allocation, db)));
    expect(blockedDeposit.every((result) => result === "DISABLED")).toBe(true);
    readiness.deposit = true;
    readiness.kyc = false;
    expect(await allocateFoundingApplication(allocation, db)).toBe("DISABLED");
    const [application] = await db.select().from(schema.foundingApplications).where(eq(schema.foundingApplications.id, applicationId));
    expect(application.status).toBe("REQUESTED");
    expect(application.slot).toBeNull();
    expect(await db.select().from(schema.foundingAllocationContributions)
      .where(eq(schema.foundingAllocationContributions.applicationId, applicationId))).toHaveLength(0);
    expect(await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.targetId, applicationId))).toHaveLength(0);
  }, 120_000);
});
