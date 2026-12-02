import "server-only";
import { and, asc, count, desc, eq, gt, lt, or, sql } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import {
  businessRules,
  depositRecords,
  financialLedgerEntries,
  investmentAccounts,
  ledgerTransactions,
  users,
  withdrawalRecords,
} from "@/db/schema";
import { decryptPii, getPiiEncryptionKey } from "@/lib/pii";
import { cursorPageResult, PAGE_SIZE, pageOffset, parseCursor, type CursorDirection } from "@/lib/pagination";

export async function getDashboardData(userId: string, pages?: {
  deposits: number; withdrawals: number; ledgerEntries: number;
}) {
  const db = getDb();
  const [
    userRows,
    deposits,
    withdrawals,
    ledgerEntries,
  ] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        referralCode: users.referralCode,
        role: users.role,
        accountStatus: users.accountStatus,
        kycStatus: users.kycStatus,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
    db
      .select({
        id: depositRecords.id,
        amountBaseUnits: depositRecords.amountBaseUnits,
        assetCode: depositRecords.assetCode,
        tokenDecimals: depositRecords.tokenDecimals,
        network: depositRecords.network,
        transactionHash: depositRecords.transactionHash,
        status: depositRecords.status,
        createdAt: depositRecords.createdAt,
      })
      .from(depositRecords)
      .where(eq(depositRecords.userId, userId))
      .orderBy(desc(depositRecords.createdAt), desc(depositRecords.id))
      .limit(pages ? PAGE_SIZE + 1 : 50).offset(pages ? pageOffset(pages.deposits) : 0),
    db
      .select({
        id: withdrawalRecords.id,
        amountBaseUnits: withdrawalRecords.amountBaseUnits,
        assetCode: withdrawalRecords.assetCode,
        tokenDecimals: withdrawalRecords.tokenDecimals,
        network: withdrawalRecords.network,
        transactionHash: withdrawalRecords.transactionHash,
        status: withdrawalRecords.status,
        createdAt: withdrawalRecords.createdAt,
      })
      .from(withdrawalRecords)
      .where(eq(withdrawalRecords.userId, userId))
      .orderBy(desc(withdrawalRecords.createdAt), desc(withdrawalRecords.id))
      .limit(pages ? PAGE_SIZE + 1 : 50).offset(pages ? pageOffset(pages.withdrawals) : 0),
    db
      .select({
        id: financialLedgerEntries.id,
        entryType: financialLedgerEntries.entryType,
        status: financialLedgerEntries.status,
        amountBaseUnits: financialLedgerEntries.amountBaseUnits,
        assetCode: financialLedgerEntries.assetCode,
        tokenDecimals: financialLedgerEntries.tokenDecimals,
        network: financialLedgerEntries.network,
        tokenContract: financialLedgerEntries.tokenContract,
        createdAt: financialLedgerEntries.createdAt,
      })
      .from(financialLedgerEntries)
      .where(eq(financialLedgerEntries.userId, userId))
      .orderBy(desc(financialLedgerEntries.createdAt), desc(financialLedgerEntries.id))
      .limit(pages ? PAGE_SIZE + 1 : 200).offset(pages ? pageOffset(pages.ledgerEntries) : 0),
  ]);

  const user = userRows[0] ?? null;
  return {
    user: user
      ? {
          ...user,
          phone: user.phone
            ? decryptPii(user.phone, getPiiEncryptionKey())
            : null,
        }
      : null,
    deposits,
    withdrawals,
    ledgerEntries,
  };
}

export async function getMemberDirectReferrals(
  userId: string,
  cursorValue?: unknown,
  direction: CursorDirection = "next",
  database: AppDatabase = getDb(),
) {
  const cursor = parseCursor(cursorValue);
  const filters = [eq(users.referredById, userId)];
  if (cursor) filters.push(or(
    direction === "next"
      ? lt(users.createdAt, cursor.createdAt)
      : gt(users.createdAt, cursor.createdAt),
    and(
      eq(users.createdAt, cursor.createdAt),
      direction === "next" ? lt(users.id, cursor.id) : gt(users.id, cursor.id),
    ),
  )!);
  const [fetched, countRows] = await Promise.all([
    database.select({
      id: users.id,
      name: users.name,
      createdAt: users.createdAt,
      verifiedDepositCount: count(ledgerTransactions.id),
    })
      .from(users)
      .leftJoin(investmentAccounts, eq(investmentAccounts.userId, users.id))
      .leftJoin(ledgerTransactions, and(
        eq(ledgerTransactions.id, investmentAccounts.sourceTransactionId),
        eq(ledgerTransactions.eventType, "VERIFIED_DEPOSIT"),
        eq(ledgerTransactions.status, "POSTED"),
        eq(ledgerTransactions.sourceType, "deposit_record"),
      ))
      .where(and(...filters))
      .groupBy(users.id, users.name, users.createdAt)
      .orderBy(
        direction === "previous" ? asc(users.createdAt) : desc(users.createdAt),
        direction === "previous" ? asc(users.id) : desc(users.id),
      )
      .limit(PAGE_SIZE + 1),
    database.select({ value: count() }).from(users).where(eq(users.referredById, userId)),
  ]);
  return {
    ...cursorPageResult(fetched, direction, Boolean(cursor)),
    totalCount: countRows[0]?.value ?? 0,
  };
}

export type DashboardLedgerEntry = Awaited<
  ReturnType<typeof getDashboardData>
>["ledgerEntries"][number];

type SummaryEntry = Pick<DashboardLedgerEntry,
  "entryType" | "status" | "amountBaseUnits" | "assetCode" | "tokenDecimals" | "network" | "tokenContract"
>;

export async function getLedgerSummaries(userId: string, db = getDb()) {
  const entries = await db.select({
    entryType: financialLedgerEntries.entryType,
    status: financialLedgerEntries.status,
    amountBaseUnits: sql<string>`sum(${financialLedgerEntries.amountBaseUnits})::text`,
    assetCode: financialLedgerEntries.assetCode,
    tokenDecimals: financialLedgerEntries.tokenDecimals,
    network: financialLedgerEntries.network,
    tokenContract: financialLedgerEntries.tokenContract,
  })
    .from(financialLedgerEntries)
    .where(eq(financialLedgerEntries.userId, userId))
    .groupBy(
      financialLedgerEntries.entryType,
      financialLedgerEntries.status,
      financialLedgerEntries.assetCode,
      financialLedgerEntries.tokenDecimals,
      financialLedgerEntries.network,
      financialLedgerEntries.tokenContract,
    );
  return summarizeLedger(entries);
}

export function summarizeLedger(entries: SummaryEntry[]) {
  const totals = new Map<
    string,
    {
      assetCode: string;
      tokenDecimals: number;
      network: string | null;
      tokenContract: string | null;
      principalBaseUnits: bigint;
      pendingReturnsBaseUnits: bigint;
      verifiedReturnsBaseUnits: bigint;
      referralEarningsBaseUnits: bigint;
      approvedRewardsBaseUnits: bigint;
      totalPaidBaseUnits: bigint;
    }
  >();

  for (const entry of entries) {
    const key = JSON.stringify([entry.assetCode, entry.tokenDecimals, entry.network, entry.tokenContract]);
    const total = totals.get(key) ?? {
      assetCode: entry.assetCode,
      tokenDecimals: entry.tokenDecimals,
      network: entry.network,
      tokenContract: entry.tokenContract,
      principalBaseUnits: 0n,
      pendingReturnsBaseUnits: 0n,
      verifiedReturnsBaseUnits: 0n,
      referralEarningsBaseUnits: 0n,
      approvedRewardsBaseUnits: 0n,
      totalPaidBaseUnits: 0n,
    };

    if (entry.status === "PENDING" && entry.entryType === "RETURN") {
      total.pendingReturnsBaseUnits += BigInt(entry.amountBaseUnits);
    }
    if (entry.status === "VERIFIED") {
      switch (entry.entryType) {
        case "DEPOSIT":
          total.principalBaseUnits += BigInt(entry.amountBaseUnits);
          break;
        case "RETURN":
          total.verifiedReturnsBaseUnits += BigInt(entry.amountBaseUnits);
          break;
        case "REFERRAL":
          total.referralEarningsBaseUnits += BigInt(entry.amountBaseUnits);
          break;
        case "REWARD":
          total.approvedRewardsBaseUnits += BigInt(entry.amountBaseUnits);
          break;
        case "WITHDRAWAL":
          total.totalPaidBaseUnits += BigInt(entry.amountBaseUnits);
          break;
        case "ADJUSTMENT":
          break;
      }
    }
    totals.set(key, total);
  }

  return [...totals.values()];
}

export async function getPublicBusinessRules() {
  return getDb()
    .select()
    .from(businessRules)
    .orderBy(businessRules.sortOrder);
}
