import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, describe, expect, it } from "vitest";
import { getAdminFinancialRecords, getAdminReferralRelationships } from "@/server/admin";
import { getMemberDepositRecords } from "@/server/deposit-records";
import { getMemberDirectReferrals } from "@/server/dashboard";
import { getAdminDepositRequests, getMemberDepositRequests } from "@/server/deposit-workflow";
import { getAdminContributionHistory, getAdminDoubleEntryLedger, getMemberInvestmentAccounts, getMemberLedgerPostings } from "@/server/ledger";
import { getPendingReferralAssessments } from "@/server/referral-assessments";
import { getAdminRetopupRequests, getMemberRetopupRequests } from "@/server/retopup";
import * as schema from "./schema";

const connectionString = process.env.USOTA_ISOLATED_FOUNDING_TEST_URL;
if (connectionString) {
  const url = new URL(connectionString);
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname) ||
      url.pathname !== "/usota_founding_test" || url.searchParams.has("host")) {
    throw new Error("Pagination tests require the disposable loopback usota_founding_test database.");
  }
}

describe.skipIf(!connectionString)("financial pagination with PostgreSQL", () => {
  const pool = connectionString ? new Pool({ connectionString }) : null;
  const db = pool ? drizzle(pool, { schema }) : null;
  afterAll(async () => { await pool?.end(); });

  it("paginates tied records deterministically and keeps member data isolated", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const memberId = randomUUID(), otherId = randomUUID();
    const createdAt = new Date("2099-01-01T00:00:00Z");
    await db.insert(schema.users).values([memberId, otherId].map((id) => ({
      id, name: "Synthetic Member", email: `${id}@example.invalid`, referralCode: randomUUID(),
    })));
    const deposits = Array.from({ length: 105 }, () => ({ id: randomUUID(), userId: memberId, amountBaseUnits: "1", createdAt }));
    const withdrawals = Array.from({ length: 105 }, () => ({ id: randomUUID(), userId: memberId, amountBaseUnits: "1", createdAt }));
    const requests = Array.from({ length: 105 }, () => ({
      id: randomUUID(), userId: memberId, requestedBaseUnits: "1", idempotencyKey: randomUUID(), createdAt,
    }));
    await db.insert(schema.depositRecords).values([...deposits, { id: randomUUID(), userId: otherId, amountBaseUnits: "1", createdAt }]);
    await db.insert(schema.withdrawalRecords).values(withdrawals);
    await db.insert(schema.retopupRequests).values([...requests, {
      id: randomUUID(), userId: otherId, requestedBaseUnits: "1", idempotencyKey: randomUUID(), createdAt,
    }]);

    const firstDeposits = await getMemberDepositRecords(memberId, db, 1);
    const secondDeposits = await getMemberDepositRecords(memberId, db, 2);
    expect(firstDeposits).toHaveLength(101);
    expect(secondDeposits.map((row) => row.id)).toEqual(deposits.map((row) => row.id).sort().reverse().slice(100));
    expect(new Set([...firstDeposits.slice(0, 100), ...secondDeposits].map((row) => row.id)).size).toBe(105);
    expect(await getMemberDepositRecords(randomUUID(), db, 2)).toEqual([]);
    const firstRequests = await getMemberRetopupRequests(memberId, db, 1);
    const secondRequests = await getMemberRetopupRequests(memberId, db, 2);
    expect(firstRequests).toHaveLength(101);
    expect(secondRequests.map((row) => row.id)).toEqual(requests.map((row) => row.id).sort().reverse().slice(100));
    expect(await getMemberRetopupRequests(otherId, db, 2)).toEqual([]);
    const adminRequests = await getAdminRetopupRequests(db, 2);
    expect(adminRequests.some((row) => requests.some((request) => request.id === row.id))).toBe(true);
    const adminRecords = await getAdminFinancialRecords(2, 2, db);
    expect(adminRecords.deposits.some((row) => deposits.some((record) => record.id === row.id))).toBe(true);
    expect(adminRecords.withdrawals.some((row) => withdrawals.some((record) => record.id === row.id))).toBe(true);
  });

  it("pages member postings without exposing another member and loads complete transaction postings", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const memberId = randomUUID(), otherId = randomUUID(), assetId = randomUUID(), memberAccountId = randomUUID();
    const createdAt = new Date("2098-01-01T00:00:00Z");
    const identity = { assetCode: "USDT", tokenDecimals: 6, network: "synthetic-network", tokenContract: "synthetic-token" };
    const transactions: string[] = Array.from({ length: 105 }, () => randomUUID());
    const olderTransactionId = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(schema.users).values([memberId, otherId].map((id) => ({
        id, name: "Synthetic Member", email: `${id}@example.invalid`, referralCode: randomUUID(),
      })));
      await tx.insert(schema.ledgerAccounts).values([
        { id: assetId, code: assetId, label: "Synthetic asset", accountType: "ASSET", ...identity },
        { id: memberAccountId, code: memberAccountId, label: "Synthetic member", accountType: "LIABILITY", ownerUserId: memberId, ...identity },
      ]);
      await tx.insert(schema.ledgerTransactions).values(transactions.map((id) => ({
        id, eventType: "MANUAL_ADJUSTMENT" as const, idempotencyKey: id, sourceType: "manual_adjustment",
        sourceId: id, reason: "Synthetic pagination fixture", createdBy: memberId, verifiedBy: memberId,
        verifiedAt: new Date(), createdAt,
      })));
      await tx.insert(schema.ledgerPostings).values(transactions.flatMap((transactionId) => [
        { id: randomUUID(), transactionId, accountId: assetId, direction: "DEBIT" as const, amountBaseUnits: "1", createdAt, ...identity },
        { id: randomUUID(), transactionId, accountId: memberAccountId, direction: "CREDIT" as const, amountBaseUnits: "1", createdAt, ...identity },
      ]));
      await tx.insert(schema.ledgerTransactions).values({
        id: olderTransactionId, eventType: "MANUAL_ADJUSTMENT", idempotencyKey: olderTransactionId,
        sourceType: "manual_adjustment", sourceId: olderTransactionId, reason: "Synthetic older transaction",
        createdBy: memberId, verifiedBy: memberId, verifiedAt: new Date(), createdAt: new Date("2000-01-01T00:00:00Z"),
      });
      await tx.insert(schema.ledgerPostings).values(Array.from({ length: 1002 }, (_, index) => ({
        id: randomUUID(), transactionId: olderTransactionId, accountId: index % 2 ? memberAccountId : assetId,
        direction: index % 2 ? "CREDIT" as const : "DEBIT" as const, amountBaseUnits: "1",
        createdAt: new Date("2099-01-01T00:00:00Z"), ...identity,
      })));
    });
    const first = await getMemberLedgerPostings(memberId, db, 1);
    const second = await getMemberLedgerPostings(memberId, db, 2);
    expect(first).toHaveLength(101);
    expect(second).toHaveLength(101);
    expect(new Set(first.slice(0, 100).map((row) => row.id)).size).toBe(100);
    expect(first.slice(0, 100).every((row) => !second.some((other) => other.id === row.id))).toBe(true);
    expect(await getMemberLedgerPostings(otherId, db, 1)).toEqual([]);
    const adminLedger = await getAdminDoubleEntryLedger(db, 1);
    const nextLedger = await getAdminDoubleEntryLedger(db, 2);
    const selected = [...adminLedger.slice(0, 100), ...nextLedger].filter((row) => transactions.includes(row.id));
    expect(selected).toHaveLength(105);
    for (const transaction of selected) {
      expect(transaction.postings).toHaveLength(2);
    }
  });

  it("makes older contribution records and non-payable assessments reachable", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const memberId = randomUUID(), assetId = randomUUID(), liabilityId = randomUUID();
    const createdAt = new Date("2097-01-01T00:00:00Z");
    const identity = { assetCode: "USDT", tokenDecimals: 6, network: "synthetic-network", tokenContract: "synthetic-token" };
    const fixtures = Array.from({ length: 105 }, () => ({
      depositId: randomUUID(), transactionId: randomUUID(), investmentId: randomUUID(),
    }));
    await db.transaction(async (tx) => {
      await tx.insert(schema.users).values({
        id: memberId, name: "Synthetic contributor", email: `${memberId}@example.invalid`, referralCode: randomUUID(),
      });
      await tx.insert(schema.depositRecords).values(fixtures.map((row) => ({
        id: row.depositId, userId: memberId, amountBaseUnits: "500000000", ...identity,
        transactionHash: `synthetic-${row.depositId}`, senderAddress: "synthetic-sender",
        receiverAddress: "synthetic-receiver", status: "CONFIRMED" as const, createdAt,
      })));
      await tx.insert(schema.ledgerAccounts).values([
        { id: assetId, code: assetId, label: "Synthetic asset", accountType: "ASSET", ...identity },
        { id: liabilityId, code: liabilityId, label: "Synthetic liability", accountType: "LIABILITY", ownerUserId: memberId, ...identity },
      ]);
      await tx.insert(schema.ledgerTransactions).values(fixtures.map((row) => ({
        id: row.transactionId, eventType: "VERIFIED_DEPOSIT" as const, idempotencyKey: row.transactionId,
        sourceType: "deposit_record", sourceId: row.depositId, reason: "Synthetic pagination fixture",
        createdBy: memberId, verifiedBy: memberId, verifiedAt: new Date(), createdAt,
      })));
      await tx.insert(schema.ledgerPostings).values(fixtures.flatMap((row) => [
        { id: randomUUID(), transactionId: row.transactionId, accountId: assetId, direction: "DEBIT" as const, amountBaseUnits: "500000000", ...identity },
        { id: randomUUID(), transactionId: row.transactionId, accountId: liabilityId, direction: "CREDIT" as const, amountBaseUnits: "500000000", ...identity },
      ]));
      await tx.insert(schema.investmentAccounts).values(fixtures.map((row) => ({
        id: row.investmentId, userId: memberId, phase: "CROWDFUNDING" as const,
        principalBaseUnits: "500000000", sourceTransactionId: row.transactionId, createdAt, ...identity,
      })));
      await tx.insert(schema.investmentAccountEvents).values(fixtures.map((row) => ({
        id: randomUUID(), investmentAccountId: row.investmentId, action: "CREATED",
        status: "PENDING_RULES" as const, actorUserId: memberId, reason: "Synthetic pagination fixture",
      })));
    });
    const first = await getAdminContributionHistory(db, 1);
    const second = await getAdminContributionHistory(db, 2);
    const assessments = await getPendingReferralAssessments(db, 2);
    const expected: string[] = fixtures.map((row) => row.investmentId).sort().reverse().slice(100);
    expect(first).toHaveLength(101);
    expect(second.filter((row) => expected.includes(row.id)).map((row) => row.id)).toEqual(expected);
    expect(assessments.filter((row) => expected.includes(row.investmentId)).map((row) => row.investmentId)).toEqual(expected);

    const memberFirst = await getMemberInvestmentAccounts(memberId, db);
    expect(memberFirst.items).toHaveLength(100);
    expect(memberFirst.nextCursor).toBeTruthy();
    const insertedInvestmentId = randomUUID();
    const insertedDepositId = randomUUID();
    const insertedTransactionId = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(schema.depositRecords).values({
        id: insertedDepositId, userId: memberId, amountBaseUnits: "500000000", ...identity,
        transactionHash: `concurrent-${insertedDepositId}`, senderAddress: "synthetic-sender",
        receiverAddress: "synthetic-receiver", status: "CONFIRMED",
        createdAt: new Date("2098-01-01T00:00:00Z"),
      });
      await tx.insert(schema.ledgerTransactions).values({
        id: insertedTransactionId, eventType: "VERIFIED_DEPOSIT", idempotencyKey: insertedTransactionId,
        sourceType: "deposit_record", sourceId: insertedDepositId, reason: "Synthetic concurrent pagination fixture",
        createdBy: memberId, verifiedBy: memberId, verifiedAt: new Date(), createdAt: new Date("2098-01-01T00:00:00Z"),
      });
      await tx.insert(schema.ledgerPostings).values([
        {
          id: randomUUID(), transactionId: insertedTransactionId, accountId: assetId,
          direction: "DEBIT", amountBaseUnits: "500000000", ...identity,
        },
        {
          id: randomUUID(), transactionId: insertedTransactionId, accountId: liabilityId,
          direction: "CREDIT", amountBaseUnits: "500000000", ...identity,
        },
      ]);
      await tx.insert(schema.investmentAccounts).values({
        id: insertedInvestmentId, userId: memberId, phase: "CROWDFUNDING" as const,
        principalBaseUnits: "500000000", sourceTransactionId: insertedTransactionId,
        createdAt: new Date("2098-01-01T00:00:00Z"), ...identity,
      });
      await tx.insert(schema.investmentAccountEvents).values({
        id: randomUUID(), investmentAccountId: insertedInvestmentId, action: "CREATED",
        status: "PENDING_RULES", actorUserId: memberId, reason: "Synthetic concurrent pagination fixture",
      });
    });
    const memberSecond = await getMemberInvestmentAccounts(memberId, db, memberFirst.nextCursor);
    expect(memberSecond.items).toHaveLength(5);
    expect(memberSecond.items.some((row) => row.id === insertedInvestmentId)).toBe(false);
    expect(memberSecond.capBases).toEqual([expect.objectContaining({ selfInvestmentBaseUnits: "53000000000", capBaseUnits: "159000000000" })]);
    expect(memberFirst.capBases).toEqual([expect.objectContaining({ selfInvestmentBaseUnits: "52500000000", capBaseUnits: "157500000000" })]);
  });

  it("uses keyset cursors for deposits and referrals without shifting after concurrent inserts", async () => {
    if (!db) throw new Error("Isolated test database is unavailable.");
    const memberId = randomUUID();
    const adminReferralRootId = randomUUID();
    const referralRootId = randomUUID();
    const memberCreatedAt = new Date("2200-01-01T00:00:00Z");
    const referralCreatedAt = new Date("2200-01-01T00:00:00Z");
    const adminRootCreatedAt = new Date("2199-01-01T00:00:00Z");
    await db.insert(schema.users).values([
      { id: memberId, name: "Synthetic deposit member", email: `${memberId}@example.invalid`, referralCode: randomUUID(), createdAt: adminRootCreatedAt },
      { id: adminReferralRootId, name: "Synthetic admin root", email: `${adminReferralRootId}@example.invalid`, referralCode: randomUUID(), createdAt: adminRootCreatedAt },
      { id: referralRootId, name: "Synthetic referral root", email: `${referralRootId}@example.invalid`, referralCode: randomUUID(), createdAt: adminRootCreatedAt },
    ]);
    const requestRows = Array.from({ length: 105 }, () => ({
      id: randomUUID(), userId: memberId, amountBaseUnits: "1000000", simulationDecimals: 6,
      assetCode: "USDT", simulationOnly: true, createdAt: memberCreatedAt, updatedAt: memberCreatedAt,
    }));
    const directRows = Array.from({ length: 105 }, () => ({
      id: randomUUID(), name: "Synthetic direct member", email: `${randomUUID()}@example.invalid`,
      referralCode: randomUUID(), referredById: referralRootId, createdAt: referralCreatedAt,
    }));
    const adminRows = Array.from({ length: 105 }, () => ({
      id: randomUUID(), name: "Synthetic admin referral", email: `${randomUUID()}@example.invalid`,
      referralCode: randomUUID(), referredById: adminReferralRootId, createdAt: new Date("2201-01-01T00:00:00Z"),
    }));
    await db.insert(schema.users).values([...directRows, ...adminRows]);
    await db.transaction(async (tx) => {
      await tx.insert(schema.depositRequests).values(requestRows);
      await tx.insert(schema.depositRequestEvents).values(requestRows.map((request) => ({
        id: randomUUID(), depositRequestId: request.id, eventType: "REQUEST_CREATED",
        fromStatus: null, toStatus: "REQUESTED" as const, actorUserId: memberId,
        reason: "Synthetic keyset pagination fixture",
      })));
    });

    const memberFirst = await getMemberDepositRequests(memberId, undefined, "next", db);
    const adminFirst = await getAdminDepositRequests(undefined, "next", db);
    const directFirst = await getMemberDirectReferrals(referralRootId, undefined, "next", db);
    const adminReferralFirst = await getAdminReferralRelationships(undefined, "next", db);
    expect(memberFirst.items).toHaveLength(100);
    expect(adminFirst.items.filter((row) => requestRows.some((request) => request.id === row.id))).toHaveLength(100);
    expect(directFirst.items).toHaveLength(100);
    expect(adminReferralFirst.relationships.filter((row) => adminRows.some((member) => member.id === row.id))).toHaveLength(100);
    expect(adminReferralFirst.relationships.find((row) => adminRows.some((member) => member.id === row.id))?.depth).toBe(1);

    const laterRequestId = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(schema.depositRequests).values({
        id: laterRequestId, userId: memberId, amountBaseUnits: "1000000",
        simulationDecimals: 6, assetCode: "USDT", simulationOnly: true,
        createdAt: new Date("2202-01-01T00:00:00Z"), updatedAt: new Date("2202-01-01T00:00:00Z"),
      });
      await tx.insert(schema.depositRequestEvents).values({
        id: randomUUID(), depositRequestId: laterRequestId, eventType: "REQUEST_CREATED",
        fromStatus: null, toStatus: "REQUESTED", actorUserId: memberId,
        reason: "Synthetic concurrent pagination fixture",
      });
    });
    const memberSecond = await getMemberDepositRequests(memberId, memberFirst.nextCursor, "next", db);
    const adminSecond = await getAdminDepositRequests(adminFirst.nextCursor, "next", db);
    const directSecond = await getMemberDirectReferrals(referralRootId, directFirst.nextCursor, "next", db);
    const adminReferralSecond = await getAdminReferralRelationships(
      adminReferralFirst.nextCursor, "next", db,
    );
    expect(memberSecond.items).toHaveLength(5);
    expect(memberSecond.items.some((request) => request.id === laterRequestId)).toBe(false);
    expect(adminSecond.items.filter((row) => requestRows.some((request) => request.id === row.id))).toHaveLength(5);
    expect(directSecond.items).toHaveLength(5);
    expect(adminReferralSecond.relationships.filter((row) => adminRows.some((member) => member.id === row.id))).toHaveLength(5);
    expect(directFirst.totalCount).toBe(105);
  });
});
