import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { auditLogs, depositRecords, investmentAccounts, ledgerTransactions, users } from "@/db/schema";
import { canReviewDeposit } from "@/lib/authorization";
import { PAGE_SIZE, pageOffset } from "@/lib/pagination";

export const depositReviewReasons = {
  INCOMPLETE: "Evidence is incomplete",
  CONFLICT: "Evidence is conflicting or duplicated",
  OTHER: "Other review concern",
} as const;
export type DepositReviewReason = keyof typeof depositReviewReasons;

export async function reviewDeposit(input: {
  recordId: string; actorUserId: string; status: "UNDER_REVIEW" | "FAILED"; reason?: DepositReviewReason;
}, database?: AppDatabase) {
  if (input.status !== "UNDER_REVIEW" && input.status !== "FAILED") return "INVALID" as const;
  if (input.status === "FAILED" && (!input.reason || !Object.hasOwn(depositReviewReasons, input.reason))) {
    return "INVALID" as const;
  }
  return (database ?? getDb()).transaction(async (tx) => {
    const [actor] = await tx.select({ role: users.role, accountStatus: users.accountStatus })
      .from(users).where(eq(users.id, input.actorUserId)).for("share").limit(1);
    if (!actor || actor.role !== "admin" || actor.accountStatus !== "ACTIVE") return "FORBIDDEN" as const;
    const [record] = await tx.select({ status: depositRecords.status }).from(depositRecords)
      .where(eq(depositRecords.id, input.recordId)).for("update").limit(1);
    if (!record) return "NOT_FOUND" as const;
    if (record.status === input.status) {
      if (input.status === "FAILED") {
        const [lastReview] = await tx.select({ metadata: auditLogs.metadata }).from(auditLogs)
          .where(and(eq(auditLogs.targetType, "deposit_record"), eq(auditLogs.targetId, input.recordId),
            eq(auditLogs.action, "DEPOSIT_RECORD_REVIEWED"), sql`${auditLogs.metadata}->>'status' = 'FAILED'`))
          .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id)).limit(1);
        const metadata = lastReview?.metadata;
        if (!metadata || typeof metadata !== "object" || !("reason" in metadata) || metadata.reason !== input.reason) {
          return "CONFLICT" as const;
        }
      }
      return "DUPLICATE" as const;
    }
    if (!canReviewDeposit(record.status, input.status)) return "NOT_REVIEWABLE" as const;
    await tx.update(depositRecords).set({ status: input.status, updatedAt: new Date() })
      .where(eq(depositRecords.id, input.recordId));
    await tx.insert(auditLogs).values({
      id: randomUUID(), actorUserId: input.actorUserId, action: "DEPOSIT_RECORD_REVIEWED",
      targetType: "deposit_record", targetId: input.recordId,
      metadata: { fromStatus: record.status, status: input.status,
        ...(input.status === "FAILED" ? { reason: input.reason } : {}) },
    });
    return "UPDATED" as const;
  });
}

export async function getMemberDepositRecords(userId: string, database?: AppDatabase, page = 1) {
  const db = database ?? getDb();
  return db.select({
    id: depositRecords.id, amountBaseUnits: depositRecords.amountBaseUnits,
    assetCode: depositRecords.assetCode, tokenDecimals: depositRecords.tokenDecimals,
    network: depositRecords.network, transactionHash: depositRecords.transactionHash,
    status: depositRecords.status, createdAt: depositRecords.createdAt,
    ledgerTransactionId: ledgerTransactions.id, phase: investmentAccounts.phase,
  }).from(depositRecords)
    .leftJoin(ledgerTransactions, and(
      eq(ledgerTransactions.sourceId, depositRecords.id),
      eq(ledgerTransactions.sourceType, "deposit_record"),
      eq(ledgerTransactions.eventType, "VERIFIED_DEPOSIT"),
      eq(ledgerTransactions.status, "POSTED"),
    ))
    .leftJoin(investmentAccounts, eq(investmentAccounts.sourceTransactionId, ledgerTransactions.id))
    .where(eq(depositRecords.userId, userId))
    .orderBy(desc(depositRecords.createdAt), desc(depositRecords.id)).limit(PAGE_SIZE + 1).offset(pageOffset(page));
}

export async function getDepositReviewHistory(ids: string[], database?: AppDatabase) {
  if (!ids.length) return [];
  return (database ?? getDb()).select({
    id: auditLogs.id, targetId: auditLogs.targetId, actorUserId: auditLogs.actorUserId,
    createdAt: auditLogs.createdAt, metadata: auditLogs.metadata,
  }).from(auditLogs).where(and(eq(auditLogs.targetType, "deposit_record"),
    eq(auditLogs.action, "DEPOSIT_RECORD_REVIEWED"), inArray(auditLogs.targetId, ids)))
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id));
}
