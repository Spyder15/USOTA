import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, type AppDatabase } from "@/db";
import { auditLogs, retopupRequestEvents, retopupRequests, users } from "@/db/schema";
import { parseRetopupAmount } from "@/lib/retopup";
import { PAGE_SIZE, pageOffset } from "@/lib/pagination";

export async function requestRetopup(input: {
  userId: string;
  amount: string;
  idempotencyKey: string;
}, database?: AppDatabase) {
  const amountBaseUnits = parseRetopupAmount(input.amount);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.idempotencyKey)) {
    throw new Error("Invalid request key.");
  }
  const db = database ?? getDb();
  return db.transaction(async (tx) => {
    const [member] = await tx.select({ accountStatus: users.accountStatus }).from(users)
      .where(eq(users.id, input.userId)).for("share").limit(1);
    if (!member || member.accountStatus !== "ACTIVE") throw new Error("Active account required.");
    const [created] = await tx.insert(retopupRequests).values({
      id: randomUUID(), userId: input.userId, requestedBaseUnits: amountBaseUnits,
      idempotencyKey: input.idempotencyKey,
    }).onConflictDoNothing({
      target: [retopupRequests.userId, retopupRequests.idempotencyKey],
    }).returning();
    if (!created) {
      const [existing] = await tx.select().from(retopupRequests).where(and(
        eq(retopupRequests.userId, input.userId),
        eq(retopupRequests.idempotencyKey, input.idempotencyKey),
      )).limit(1);
      if (!existing || existing.requestedBaseUnits !== amountBaseUnits) {
        throw new Error("Request key already used for a different amount.");
      }
      return { result: "DUPLICATE" as const, id: existing.id };
    }
    await tx.insert(auditLogs).values({
      id: randomUUID(), actorUserId: input.userId, action: "RETOPUP_REQUESTED",
      targetType: "retopup_request", targetId: created.id,
      metadata: { requestedBaseUnits: amountBaseUnits, decimals: 36, assetCode: "USDT" },
    });
    return { result: "REQUESTED" as const, id: created.id };
  });
}

export async function getMemberRetopupRequests(userId: string, database?: AppDatabase, page = 1) {
  const review = alias(retopupRequestEvents, "member_review");
  const withdrawal = alias(retopupRequestEvents, "member_withdrawal");
  const rows = await (database ?? getDb()).select({
    id: retopupRequests.id, requestedBaseUnits: retopupRequests.requestedBaseUnits,
    createdAt: retopupRequests.createdAt, reviewedAt: review.createdAt, withdrawnAt: withdrawal.createdAt,
  }).from(retopupRequests)
    .leftJoin(review, and(eq(review.requestId, retopupRequests.id), eq(review.eventType, "REVIEW_STARTED")))
    .leftJoin(withdrawal, and(eq(withdrawal.requestId, retopupRequests.id), eq(withdrawal.eventType, "WITHDRAWN")))
    .where(eq(retopupRequests.userId, userId))
    .orderBy(desc(retopupRequests.createdAt), desc(retopupRequests.id)).limit(PAGE_SIZE + 1).offset(pageOffset(page));
  return rows.map(withStatus);
}

export async function getAdminRetopupRequests(database?: AppDatabase, page = 1) {
  const review = alias(retopupRequestEvents, "admin_review");
  const withdrawal = alias(retopupRequestEvents, "admin_withdrawal");
  const rows = await (database ?? getDb()).select({
    id: retopupRequests.id, requestedBaseUnits: retopupRequests.requestedBaseUnits,
    createdAt: retopupRequests.createdAt, userName: users.name, email: users.email,
    reviewedAt: review.createdAt, withdrawnAt: withdrawal.createdAt,
  }).from(retopupRequests).innerJoin(users, eq(users.id, retopupRequests.userId))
    .leftJoin(review, and(eq(review.requestId, retopupRequests.id), eq(review.eventType, "REVIEW_STARTED")))
    .leftJoin(withdrawal, and(eq(withdrawal.requestId, retopupRequests.id), eq(withdrawal.eventType, "WITHDRAWN")))
    .orderBy(desc(retopupRequests.createdAt), desc(retopupRequests.id)).limit(PAGE_SIZE + 1).offset(pageOffset(page));
  return rows.map(withStatus);
}

function withStatus<T extends { reviewedAt: Date | null; withdrawnAt: Date | null }>(row: T) {
  return {
    ...row,
    status: row.withdrawnAt ? "WITHDRAWN" as const : row.reviewedAt ? "UNDER_REVIEW" as const : "REQUESTED" as const,
  };
}

export async function transitionRetopupRequest(input: {
  requestId: string;
  actorUserId: string;
  action: "REVIEW_STARTED" | "WITHDRAWN";
}, database?: AppDatabase) {
  return (database ?? getDb()).transaction(async (tx) => {
    const [request] = await tx.select().from(retopupRequests)
      .where(eq(retopupRequests.id, input.requestId)).for("update").limit(1);
    if (!request || (input.action === "WITHDRAWN" && request.userId !== input.actorUserId)) return "NOT_FOUND" as const;
    const [actor] = await tx.select({ role: users.role, accountStatus: users.accountStatus })
      .from(users).where(eq(users.id, input.actorUserId)).for("share").limit(1);
    if (!actor || actor.accountStatus !== "ACTIVE" ||
        (input.action === "REVIEW_STARTED" && actor.role !== "admin")) return "FORBIDDEN" as const;
    const events = await tx.select({ eventType: retopupRequestEvents.eventType }).from(retopupRequestEvents)
      .where(eq(retopupRequestEvents.requestId, request.id));
    if (events.some((event) => event.eventType === "WITHDRAWN")) {
      return input.action === "WITHDRAWN" ? "DUPLICATE" as const : "UNAVAILABLE" as const;
    }
    if (events.some((event) => event.eventType === input.action)) return "DUPLICATE" as const;
    await tx.insert(retopupRequestEvents).values({
      id: randomUUID(), requestId: request.id, eventType: input.action, actorUserId: input.actorUserId,
    });
    await tx.insert(auditLogs).values({
      id: randomUUID(), actorUserId: input.actorUserId, action: `RETOPUP_${input.action}`,
      targetType: "retopup_request", targetId: request.id,
      metadata: { eligibilityDetermined: false },
    });
    return input.action;
  });
}
