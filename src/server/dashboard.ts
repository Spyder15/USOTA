import "server-only";
import { and, count, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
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

export async function getDashboardData(userId: string) {
  const db = getDb();
  const [
    userRows,
    deposits,
    withdrawals,
    ledgerEntries,
    directReferrals,
    directReferralCountRows,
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
      .orderBy(desc(depositRecords.createdAt))
      .limit(50),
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
      .orderBy(desc(withdrawalRecords.createdAt))
      .limit(50),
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
      .orderBy(desc(financialLedgerEntries.createdAt))
      .limit(200),
    db
      .select({
        id: users.id,
        name: users.name,
        createdAt: users.createdAt,
        verifiedDepositCount: count(ledgerTransactions.id),
      })
      .from(users)
      .leftJoin(investmentAccounts, eq(investmentAccounts.userId, users.id))
      .leftJoin(
        ledgerTransactions,
        and(
          eq(
            ledgerTransactions.id,
            investmentAccounts.sourceTransactionId,
          ),
          eq(ledgerTransactions.eventType, "VERIFIED_DEPOSIT"),
          eq(ledgerTransactions.status, "POSTED"),
          eq(ledgerTransactions.sourceType, "deposit_record"),
        ),
      )
      .where(eq(users.referredById, userId))
      .groupBy(users.id, users.name, users.createdAt)
      .orderBy(desc(users.createdAt))
      .limit(200),
    db
      .select({ value: count() })
      .from(users)
      .where(eq(users.referredById, userId)),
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
    directReferrals,
    directReferralCount: directReferralCountRows[0]?.value ?? 0,
  };
}

export type DashboardLedgerEntry = Awaited<
  ReturnType<typeof getDashboardData>
>["ledgerEntries"][number];

export function summarizeLedger(entries: DashboardLedgerEntry[]) {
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
    const key = `${entry.assetCode}:${entry.tokenDecimals}:${entry.network ?? "pending"}:${entry.tokenContract ?? "pending"}`;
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
