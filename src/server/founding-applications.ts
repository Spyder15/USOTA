import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { auditLogs, depositRecords, foundingAllocationContributions, foundingApplications, investmentAccounts, kycSubmissions, ledgerTransactions, users } from "@/db/schema";
import { areFinancialLedgerWritesEnabled } from "@/server/ledger";
import { isKycEvidenceWorkflowReady, isKycVerificationAvailable } from "@/server/verification-providers";

export function areFoundingAllocationsEnabled() {
  return process.env.FOUNDING_ALLOCATIONS_ENABLED === "true" &&
    areFinancialLedgerWritesEnabled() && isKycVerificationAvailable() && isKycEvidenceWorkflowReady();
}

export async function requestFoundingApplication(userId: string, db: AppDatabase = getDb()) {
  return db.transaction(async (tx) => {
    const [member] = await tx.select({ accountStatus: users.accountStatus }).from(users)
      .where(eq(users.id, userId)).for("share").limit(1);
    if (!member || member.accountStatus !== "ACTIVE") return "ACCOUNT_INACTIVE" as const;
    const [inserted] = await tx.insert(foundingApplications).values({
      id: randomUUID(),
      userId,
      status: "REQUESTED",
    }).onConflictDoNothing({ target: foundingApplications.userId })
      .returning({ id: foundingApplications.id });
    const [reopened] = inserted ? [] : await tx.update(foundingApplications)
      .set({ status: "REQUESTED", updatedAt: new Date() })
      .where(and(eq(foundingApplications.userId, userId), eq(foundingApplications.status, "WITHDRAWN")))
      .returning({ id: foundingApplications.id });
    const application = inserted ?? reopened;
    if (!application) return "UNCHANGED" as const;
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: userId,
      action: "FOUNDING_APPLICATION_REQUESTED",
      targetType: "founding_application",
      targetId: application.id,
      metadata: { reopened: Boolean(reopened) },
    });
    return "REQUESTED" as const;
  });
}

export async function withdrawFoundingApplication(userId: string, db: AppDatabase = getDb()) {
  return db.transaction(async (tx) => {
    const [member] = await tx.select({ accountStatus: users.accountStatus }).from(users)
      .where(eq(users.id, userId)).for("share").limit(1);
    if (!member || member.accountStatus !== "ACTIVE") return "ACCOUNT_INACTIVE" as const;
    const [application] = await tx.update(foundingApplications)
      .set({ status: "WITHDRAWN", updatedAt: new Date() })
      .where(and(eq(foundingApplications.userId, userId), eq(foundingApplications.status, "REQUESTED")))
      .returning({ id: foundingApplications.id });
    if (!application) return "NOT_REQUESTED" as const;
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: userId,
      action: "FOUNDING_APPLICATION_WITHDRAWN",
      targetType: "founding_application",
      targetId: application.id,
    });
    return "WITHDRAWN" as const;
  });
}

export async function getFoundingApplication(userId: string, db: AppDatabase = getDb()) {
  const [application] = await db.select({
    status: foundingApplications.status,
    slot: foundingApplications.slot,
    createdAt: foundingApplications.createdAt,
    updatedAt: foundingApplications.updatedAt,
  }).from(foundingApplications).where(eq(foundingApplications.userId, userId)).limit(1);
  return application ?? null;
}

export async function getAdminFoundingApplications(page = 1, db: AppDatabase = getDb()) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 21474836) throw new Error("Invalid page.");
  const rows = await db.select({
    id: foundingApplications.id,
    name: users.name,
    email: users.email,
    kycStatus: users.kycStatus,
    status: foundingApplications.status,
    slot: foundingApplications.slot,
    updatedAt: foundingApplications.updatedAt,
  }).from(foundingApplications)
    .innerJoin(users, eq(users.id, foundingApplications.userId))
    .orderBy(desc(foundingApplications.createdAt), desc(foundingApplications.id))
    .limit(101).offset((page - 1) * 100);
  const applications = rows.slice(0, 100);
  const history = applications.length ? await db.select({
    id: auditLogs.id, targetId: auditLogs.targetId, actorUserId: auditLogs.actorUserId,
    action: auditLogs.action, createdAt: auditLogs.createdAt, metadata: auditLogs.metadata,
  }).from(auditLogs).where(and(eq(auditLogs.targetType, "founding_application"),
    inArray(auditLogs.targetId, applications.map((application) => application.id))))
    .orderBy(desc(auditLogs.createdAt)) : [];
  return {
    applications: applications.map((application) => ({
      ...application, history: history.filter((event) => event.targetId === application.id),
    })),
    hasNextPage: rows.length > 100,
  };
}

export async function rejectFoundingApplication(input: {
  applicationId: string;
  actorUserId: string;
  reason: string;
}, db: AppDatabase = getDb()) {
  if (input.reason.trim().length < 10 || input.reason.length > 500) throw new Error("A reason of 10 to 500 characters is required.");
  return db.transaction(async (tx) => {
    const [actor] = await tx.select({ role: users.role, accountStatus: users.accountStatus })
      .from(users).where(eq(users.id, input.actorUserId)).for("share").limit(1);
    if (!actor || actor.role !== "admin" || actor.accountStatus !== "ACTIVE") return "FORBIDDEN" as const;
    const [application] = await tx.update(foundingApplications)
      .set({ status: "REJECTED", updatedAt: new Date() })
      .where(and(eq(foundingApplications.id, input.applicationId), eq(foundingApplications.status, "REQUESTED")))
      .returning({ id: foundingApplications.id });
    if (!application) return "NOT_REQUESTED" as const;
    await tx.insert(auditLogs).values({
      id: randomUUID(), actorUserId: input.actorUserId, action: "FOUNDING_APPLICATION_REJECTED",
      targetType: "founding_application", targetId: application.id,
      metadata: { reason: input.reason },
    });
    return "REJECTED" as const;
  });
}

export async function allocateFoundingApplication(input: {
  applicationId: string;
  actorUserId: string;
  reason: string;
}, db: AppDatabase = getDb()) {
  if (!areFoundingAllocationsEnabled()) return "DISABLED" as const;
  if (input.reason.trim().length < 10 || input.reason.length > 500) throw new Error("A reason of 10 to 500 characters is required.");
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(194828, 4072)`);
    const [actor] = await tx.select({ role: users.role, accountStatus: users.accountStatus })
      .from(users).where(eq(users.id, input.actorUserId)).for("share").limit(1);
    if (!actor || actor.role !== "admin" || actor.accountStatus !== "ACTIVE") return "FORBIDDEN" as const;
    const [application] = await tx.select({
      id: foundingApplications.id,
      userId: foundingApplications.userId,
      status: foundingApplications.status,
      kycStatus: users.kycStatus,
      accountStatus: users.accountStatus,
    }).from(foundingApplications)
      .innerJoin(users, eq(users.id, foundingApplications.userId))
      .where(eq(foundingApplications.id, input.applicationId))
      .for("update", { of: [foundingApplications, users] })
      .limit(1);
    if (!application || application.status !== "REQUESTED") return "NOT_REQUESTED" as const;
    if (application.accountStatus !== "ACTIVE") return "ACCOUNT_INACTIVE" as const;
    const [kyc] = await tx.select({ id: kycSubmissions.id }).from(kycSubmissions)
      .where(and(
        eq(kycSubmissions.userId, application.userId),
        eq(kycSubmissions.status, "APPROVED"),
        isNotNull(kycSubmissions.reviewedAt),
        isNotNull(kycSubmissions.reviewedBy),
      )).for("update").limit(1);
    if (application.kycStatus !== "APPROVED" || !kyc) return "KYC_REQUIRED" as const;
    const investments = await tx.select({
      id: investmentAccounts.id,
      principalBaseUnits: investmentAccounts.principalBaseUnits,
      tokenDecimals: investmentAccounts.tokenDecimals,
    })
      .from(investmentAccounts)
      .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, investmentAccounts.sourceTransactionId))
      .innerJoin(depositRecords, eq(depositRecords.id, ledgerTransactions.sourceId))
      .where(and(
        eq(investmentAccounts.userId, application.userId),
        eq(investmentAccounts.phase, "FOUNDING"),
        eq(investmentAccounts.assetCode, "USDT"),
        eq(ledgerTransactions.eventType, "VERIFIED_DEPOSIT"),
        eq(ledgerTransactions.status, "POSTED"),
        eq(ledgerTransactions.sourceType, "deposit_record"),
        eq(depositRecords.status, "CONFIRMED"),
      )).orderBy(asc(investmentAccounts.createdAt), asc(investmentAccounts.id));
    const used: string[] = [];
    let principalAt36Decimals = 0n;
    for (const investment of investments) {
      principalAt36Decimals += BigInt(investment.principalBaseUnits) * 10n ** BigInt(36 - investment.tokenDecimals);
      used.push(investment.id);
      if (principalAt36Decimals >= 3000n * 10n ** 36n) break;
    }
    if (principalAt36Decimals < 3000n * 10n ** 36n) return "CONTRIBUTION_REQUIRED" as const;
    const slots = await tx.execute<{ slot: number }>(sql`
      SELECT n AS slot FROM generate_series(1, 100) n
      WHERE NOT EXISTS (SELECT 1 FROM founding_applications f WHERE f.slot = n)
      ORDER BY n LIMIT 1
    `);
    const slot = slots.rows[0]?.slot;
    if (slot === undefined) return "FULL" as const;
    await tx.update(foundingApplications)
      .set({ status: "ALLOCATED", slot, investmentAccountId: used[0], updatedAt: new Date() })
      .where(eq(foundingApplications.id, application.id));
    await tx.insert(foundingAllocationContributions).values(used.map((investmentAccountId) => ({
      id: randomUUID(), applicationId: application.id, investmentAccountId,
    })));
    await tx.insert(auditLogs).values({
      id: randomUUID(), actorUserId: input.actorUserId, action: "FOUNDING_MEMBERSHIP_ALLOCATED",
      targetType: "founding_application", targetId: application.id,
      metadata: { reason: input.reason, contributionCount: used.length, slot },
    });
    return "ALLOCATED" as const;
  });
}
