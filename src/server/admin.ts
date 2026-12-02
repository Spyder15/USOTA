import "server-only";
import { alias } from "drizzle-orm/pg-core";
import { and, asc, count, desc, eq, gt, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { cursorPageResult, PAGE_SIZE, pageOffset, parseCursor, type CursorDirection } from "@/lib/pagination";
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

export async function getAdminUsers(search = "", page = 1, database?: AppDatabase) {
  const db = database ?? getDb();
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
    .orderBy(desc(users.createdAt), desc(users.id))
    .limit(PAGE_SIZE + 1).offset(pageOffset(page));
}

export async function getAdminReferralRelationships(
  cursorValue?: unknown,
  direction: CursorDirection = "next",
  db: AppDatabase = getDb(),
) {
  const cursor = parseCursor(cursorValue);
  const filters = [];
  if (cursor) filters.push(or(
    direction === "next" ? lt(users.createdAt, cursor.createdAt) : gt(users.createdAt, cursor.createdAt),
    and(
      eq(users.createdAt, cursor.createdAt),
      direction === "next" ? lt(users.id, cursor.id) : gt(users.id, cursor.id),
    ),
  )!);
  const selectedRows = await (filters.length
    ? db.select({
        id: users.id, name: users.name, email: users.email,
        referralCode: users.referralCode, referredById: users.referredById, createdAt: users.createdAt,
      }).from(users).where(and(...filters))
    : db.select({
        id: users.id, name: users.name, email: users.email,
        referralCode: users.referralCode, referredById: users.referredById, createdAt: users.createdAt,
      }).from(users))
    .orderBy(
      direction === "previous" ? asc(users.createdAt) : desc(users.createdAt),
      direction === "previous" ? asc(users.id) : desc(users.id),
    )
    .limit(PAGE_SIZE + 1);
  const page = cursorPageResult(selectedRows, direction, Boolean(cursor));
  const accounts = page.items;
  const accountIds = accounts.map((account) => account.id);
  const accountIdsValues = sql.join(accountIds.map((id) => sql`(${id}::text)`), sql`,`);
  const [ancestorResult, placements, treeSettings, activityRows] = await Promise.all([
    accountIds.length
      ? db.execute<{
          id: string; name: string; email: string; referralCode: string;
          referredById: string | null; createdAt: Date | string;
        }>(sql`
          WITH RECURSIVE ancestors AS (
            SELECT u.id, u.name, u.email, u.referral_code AS "referralCode",
                   u.referred_by_id AS "referredById", u."createdAt" AS "createdAt",
                   ARRAY[u.id]::text[] AS path
            FROM "user" u
            WHERE u.id IN (SELECT id FROM (VALUES ${accountIdsValues}) AS selected(id))
            UNION ALL
            SELECT parent.id, parent.name, parent.email, parent.referral_code,
                   parent.referred_by_id, parent."createdAt", a.path || parent.id
            FROM "user" parent
            JOIN ancestors a ON parent.id = a."referredById"
            WHERE NOT parent.id = ANY(a.path) AND cardinality(a.path) < 1000
          )
          SELECT DISTINCT ON (id) id, name, email, "referralCode", "referredById", "createdAt"
          FROM ancestors
          ORDER BY id
        `)
      : Promise.resolve({ rows: [] }),
    accountIds.length ? db.select({
      userId: binaryPlacements.userId,
      sponsorUserId: binaryPlacements.sponsorUserId,
      parentUserId: binaryPlacements.parentUserId,
      leg: binaryPlacements.leg,
    }).from(binaryPlacements).where(inArray(binaryPlacements.userId, accountIds)) : Promise.resolve([]),
    db.select().from(binaryTreeSettings).limit(1),
    accountIds.length ? db
      .select({
        userId: investmentAccounts.userId,
        verifiedDepositCount: count(),
      })
      .from(investmentAccounts)
      .innerJoin(
        ledgerTransactions,
        and(
          eq(ledgerTransactions.id, investmentAccounts.sourceTransactionId),
          eq(ledgerTransactions.eventType, "VERIFIED_DEPOSIT"),
          eq(ledgerTransactions.status, "POSTED"),
          eq(ledgerTransactions.sourceType, "deposit_record"),
        ),
      )
      .where(inArray(investmentAccounts.userId, accountIds))
      .groupBy(investmentAccounts.userId) : Promise.resolve([]),
  ]);
  const ancestry = new Map(ancestorResult.rows.map((row) => [
    row.id,
    { ...row, createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt) },
  ]));
  const relationshipsById = new Map(buildReferralTree([...ancestry.values()]).map((account) => [account.id, account]));
  const placementsByUser = new Map(placements.map((row) => [row.userId, row]));
  const verifiedCountsByUser = new Map(
    activityRows.map((row) => [row.userId, row.verifiedDepositCount]),
  );

  return {
    ...page,
    relationships: accounts.map((account) => ({
      ...relationshipsById.get(account.id)!,
      verifiedDepositCount: verifiedCountsByUser.get(account.id) ?? 0,
      binaryPlacement: placementsByUser.get(account.id) ?? null,
    })),
    binaryTreeSettings: treeSettings[0] ?? null,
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

export async function getAdminFinancialRecords(depositPage = 1, withdrawalPage = 1, database?: AppDatabase) {
  const db = database ?? getDb();
  const [deposits, withdrawals] = await Promise.all([
    db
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
      .orderBy(desc(depositRecords.createdAt), desc(depositRecords.id))
      .limit(PAGE_SIZE + 1).offset(pageOffset(depositPage)),
    db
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
      .orderBy(desc(withdrawalRecords.createdAt), desc(withdrawalRecords.id))
      .limit(PAGE_SIZE + 1).offset(pageOffset(withdrawalPage)),
  ]);

  return { deposits, withdrawals };
}

export async function getAdminLedgerData(entryPage = 1, auditPage = 1) {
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
      .orderBy(desc(financialLedgerEntries.createdAt), desc(financialLedgerEntries.id))
      .limit(PAGE_SIZE + 1).offset(pageOffset(entryPage)),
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
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(PAGE_SIZE + 1).offset(pageOffset(auditPage)),
  ]);

  return { ledgerEntries, auditHistory };
}
