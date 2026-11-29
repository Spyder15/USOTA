import "server-only";
import { alias } from "drizzle-orm/pg-core";
import { and, asc, count, desc, eq, ilike } from "drizzle-orm";
import { getDb } from "@/db";
import {
  depositRecords,
  auditLogs,
  binaryPlacements,
  binaryTreeSettings,
  financialLedgerEntries,
  investmentAccounts,
  kycSubmissions,
  ledgerTransactions,
  users,
  withdrawalRecords,
} from "@/db/schema";
import { buildReferralTree } from "@/lib/referral-tree";

export async function getAdminOverview() {
  const db = getDb();
  const [usersCount, kycCount, depositCount, withdrawalCount] =
    await Promise.all([
      db.select({ value: count() }).from(users),
      db.select({ value: count() }).from(kycSubmissions),
      db.select({ value: count() }).from(depositRecords),
      db.select({ value: count() }).from(withdrawalRecords),
    ]);

  return {
    users: usersCount[0]?.value ?? 0,
    kycSubmissions: kycCount[0]?.value ?? 0,
    deposits: depositCount[0]?.value ?? 0,
    withdrawals: withdrawalCount[0]?.value ?? 0,
  };
}

export async function getAdminUsers(search = "") {
  const db = getDb();
  const normalizedSearch = search.trim().slice(0, 100);
  const query = db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      accountStatus: users.accountStatus,
      kycStatus: users.kycStatus,
      createdAt: users.createdAt,
    })
    .from(users);

  return (normalizedSearch
    ? query.where(ilike(users.email, `%${normalizedSearch}%`))
    : query
  )
    .orderBy(desc(users.createdAt))
    .limit(100);
}

export async function getAdminReferralRelationships() {
  const db = getDb();
  const [accounts, placements, treeSettings, activityRows] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        referralCode: users.referralCode,
        referredById: users.referredById,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(asc(users.createdAt))
      .limit(2_000),
    db
      .select({
        userId: binaryPlacements.userId,
        sponsorUserId: binaryPlacements.sponsorUserId,
        parentUserId: binaryPlacements.parentUserId,
        leg: binaryPlacements.leg,
      })
      .from(binaryPlacements)
      .orderBy(asc(binaryPlacements.createdAt))
      .limit(2_000),
    db.select().from(binaryTreeSettings).limit(1),
    db
      .select({
        userId: investmentAccounts.userId,
        verifiedDepositCount: count(),
      })
      .from(investmentAccounts)
      .innerJoin(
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
      .groupBy(investmentAccounts.userId),
  ]);
  const placementsByUser = new Map(placements.map((row) => [row.userId, row]));
  const verifiedCountsByUser = new Map(
    activityRows.map((row) => [row.userId, row.verifiedDepositCount]),
  );

  return {
    relationships: buildReferralTree(accounts).map((account) => ({
      ...account,
      verifiedDepositCount: verifiedCountsByUser.get(account.id) ?? 0,
      binaryPlacement: placementsByUser.get(account.id) ?? null,
    })),
    binaryTreeSettings: treeSettings[0] ?? null,
    possiblyTruncated: accounts.length === 2_000,
  };
}

export async function getAdminKycSubmissions() {
  return getDb()
    .select({
      id: kycSubmissions.id,
      userId: users.id,
      name: users.name,
      email: users.email,
      status: kycSubmissions.status,
      submittedAt: kycSubmissions.submittedAt,
      reviewedAt: kycSubmissions.reviewedAt,
      reviewNote: kycSubmissions.reviewNote,
    })
    .from(kycSubmissions)
    .innerJoin(users, eq(kycSubmissions.userId, users.id))
    .orderBy(desc(kycSubmissions.submittedAt))
    .limit(100);
}

export async function getAdminFinancialRecords() {
  const [deposits, withdrawals] = await Promise.all([
    getDb()
      .select({
        id: depositRecords.id,
        userName: users.name,
        email: users.email,
        amountBaseUnits: depositRecords.amountBaseUnits,
        assetCode: depositRecords.assetCode,
        tokenDecimals: depositRecords.tokenDecimals,
        network: depositRecords.network,
        transactionHash: depositRecords.transactionHash,
        status: depositRecords.status,
        createdAt: depositRecords.createdAt,
      })
      .from(depositRecords)
      .innerJoin(users, eq(depositRecords.userId, users.id))
      .orderBy(desc(depositRecords.createdAt))
      .limit(100),
    getDb()
      .select({
        id: withdrawalRecords.id,
        userName: users.name,
        email: users.email,
        amountBaseUnits: withdrawalRecords.amountBaseUnits,
        assetCode: withdrawalRecords.assetCode,
        tokenDecimals: withdrawalRecords.tokenDecimals,
        network: withdrawalRecords.network,
        transactionHash: withdrawalRecords.transactionHash,
        status: withdrawalRecords.status,
        createdAt: withdrawalRecords.createdAt,
      })
      .from(withdrawalRecords)
      .innerJoin(users, eq(withdrawalRecords.userId, users.id))
      .orderBy(desc(withdrawalRecords.createdAt))
      .limit(100),
  ]);

  return { deposits, withdrawals };
}

export async function getAdminLedgerData() {
  const auditActor = alias(users, "audit_actor");
  const [ledgerEntries, auditHistory] = await Promise.all([
    getDb()
      .select({
        id: financialLedgerEntries.id,
        userName: users.name,
        email: users.email,
        entryType: financialLedgerEntries.entryType,
        status: financialLedgerEntries.status,
        amountBaseUnits: financialLedgerEntries.amountBaseUnits,
        assetCode: financialLedgerEntries.assetCode,
        tokenDecimals: financialLedgerEntries.tokenDecimals,
        network: financialLedgerEntries.network,
        referenceType: financialLedgerEntries.referenceType,
        referenceId: financialLedgerEntries.referenceId,
        createdAt: financialLedgerEntries.createdAt,
      })
      .from(financialLedgerEntries)
      .innerJoin(users, eq(financialLedgerEntries.userId, users.id))
      .orderBy(desc(financialLedgerEntries.createdAt))
      .limit(200),
    getDb()
      .select({
        id: auditLogs.id,
        actorUserId: auditLogs.actorUserId,
        actorName: auditActor.name,
        actorEmail: auditActor.email,
        action: auditLogs.action,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(auditActor, eq(auditLogs.actorUserId, auditActor.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(200),
  ]);

  return { ledgerEntries, auditHistory };
}
