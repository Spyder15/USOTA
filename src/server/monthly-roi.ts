import "server-only";
import { randomUUID } from "node:crypto";
import { and, count, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { auditLogs, depositRecords, investmentAccounts, ledgerTransactions, monthlyRoiClosings, monthlyRoiEvents, users } from "@/db/schema";
import { monthlyPeriodBounds, parseMonthlyRoiValue } from "@/lib/monthly-roi";
import { PAGE_SIZE, pageOffset } from "@/lib/pagination";

type InputKind = "PERCENT" | "USDT_AMOUNT";
function validInput(kind: string, value: string, reason: string) {
  if (kind !== "PERCENT" && kind !== "USDT_AMOUNT") throw new Error("Invalid input type.");
  if (reason.trim().length < 10 || reason.length > 500) throw new Error("A reason of 10 to 500 characters is required.");
  return parseMonthlyRoiValue(value);
}

export async function createMonthlyRoiDraft(input: {
  period: string; inputKind: InputKind; value: string; reason: string; actorUserId: string;
}, database?: AppDatabase) {
  monthlyPeriodBounds(input.period);
  const valueScaled = validInput(input.inputKind, input.value, input.reason);
  return (database ?? getDb()).transaction(async (tx) => {
    const [actor] = await tx.select({ role: users.role, accountStatus: users.accountStatus })
      .from(users).where(eq(users.id, input.actorUserId)).limit(1);
    if (!actor || actor.role !== "admin" || actor.accountStatus !== "ACTIVE") return "FORBIDDEN" as const;
    const [created] = await tx.insert(monthlyRoiClosings).values({
      id: randomUUID(), period: input.period, inputKind: input.inputKind, valueScaled,
      reason: input.reason.trim(), createdBy: input.actorUserId,
    }).onConflictDoNothing({ target: monthlyRoiClosings.period }).returning();
    if (!created) return "DUPLICATE" as const;
    await tx.insert(auditLogs).values({
      id: randomUUID(), actorUserId: input.actorUserId, action: "MONTHLY_ROI_INPUT_CREATED",
      targetType: "monthly_roi_closing", targetId: created.id,
      metadata: { period: input.period, inputKind: input.inputKind, valueScaled, reason: input.reason.trim() },
    });
    return "CREATED" as const;
  });
}

export async function updateMonthlyRoiInput(input: {
  closingId: string; actorUserId: string; expectedRevision: number;
  action: "REVISED" | "FINALIZED" | "CORRECTED";
  inputKind?: InputKind; value?: string; reason: string;
}, database?: AppDatabase) {
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 ||
      input.reason.trim().length < 10 || input.reason.length > 500) throw new Error("Invalid revision or reason.");
  if (!["REVISED", "FINALIZED", "CORRECTED"].includes(input.action)) throw new Error("Invalid action.");
  const changedValue = input.action === "FINALIZED" ? null : validInput(input.inputKind ?? "", input.value ?? "", input.reason);
  return (database ?? getDb()).transaction(async (tx) => {
    const [actor] = await tx.select({ role: users.role, accountStatus: users.accountStatus })
      .from(users).where(eq(users.id, input.actorUserId)).limit(1);
    if (!actor || actor.role !== "admin" || actor.accountStatus !== "ACTIVE") return "FORBIDDEN" as const;
    const [closing] = await tx.select().from(monthlyRoiClosings)
      .where(eq(monthlyRoiClosings.id, input.closingId)).for("update").limit(1);
    if (!closing) return "NOT_FOUND" as const;
    const history = await tx.select().from(monthlyRoiEvents)
      .where(eq(monthlyRoiEvents.closingId, closing.id)).orderBy(desc(monthlyRoiEvents.revision));
    const last = history[0];
    if ((last?.revision ?? 0) !== input.expectedRevision) return "STALE" as const;
    const finalized = history.some((event) => event.eventType === "FINALIZED");
    if ((input.action === "CORRECTED") !== finalized) return "INVALID_STATE" as const;
    const inputKind = input.action === "FINALIZED" ? (last?.inputKind ?? closing.inputKind) : input.inputKind!;
    const valueScaled = input.action === "FINALIZED" ? (last?.valueScaled ?? closing.valueScaled) : changedValue!;
    const revision = input.expectedRevision + 1;
    await tx.insert(monthlyRoiEvents).values({
      id: randomUUID(), closingId: closing.id, revision, eventType: input.action, inputKind,
      valueScaled, reason: input.reason.trim(), actorUserId: input.actorUserId,
    });
    await tx.insert(auditLogs).values({
      id: randomUUID(), actorUserId: input.actorUserId, action: `MONTHLY_ROI_${input.action}`,
      targetType: "monthly_roi_closing", targetId: closing.id,
      metadata: { period: closing.period, revision, inputKind, valueScaled, reason: input.reason.trim() },
    });
    return input.action;
  });
}

export async function getMonthlyRoiClosings(database?: AppDatabase, period?: string, page = 1) {
  const db = database ?? getDb();
  const closings = await db.select().from(monthlyRoiClosings)
    .where(period ? eq(monthlyRoiClosings.period, period) : undefined)
    .orderBy(desc(monthlyRoiClosings.period)).limit(PAGE_SIZE + 1).offset(pageOffset(page));
  if (!closings.length) return [];
  const events = await db.select().from(monthlyRoiEvents)
    .where(inArray(monthlyRoiEvents.closingId, closings.map((row) => row.id)))
    .orderBy(desc(monthlyRoiEvents.revision));
  return closings.map((closing) => {
    const history = events.filter((event) => event.closingId === closing.id);
    const latest = history[0];
    return {
      ...closing, history, revision: latest?.revision ?? 0,
      currentKind: latest?.inputKind ?? closing.inputKind, currentValue: latest?.valueScaled ?? closing.valueScaled,
      finalized: history.some((event) => event.eventType === "FINALIZED"),
    };
  });
}

export async function getMonthlyContributionPreview(period: string, database?: AppDatabase) {
  const { start, end } = monthlyPeriodBounds(period);
  return (database ?? getDb()).select({
    phase: investmentAccounts.phase,
    assetCode: investmentAccounts.assetCode,
    tokenDecimals: investmentAccounts.tokenDecimals,
    network: investmentAccounts.network,
    tokenContract: investmentAccounts.tokenContract,
    contributionCount: count(),
    totalBaseUnits: sql<string>`sum(${investmentAccounts.principalBaseUnits})::text`,
  }).from(investmentAccounts)
    .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, investmentAccounts.sourceTransactionId))
    .innerJoin(depositRecords, eq(depositRecords.id, ledgerTransactions.sourceId))
    .where(and(
      eq(ledgerTransactions.eventType, "VERIFIED_DEPOSIT"), eq(ledgerTransactions.status, "POSTED"),
      eq(ledgerTransactions.sourceType, "deposit_record"), eq(depositRecords.status, "CONFIRMED"),
      eq(depositRecords.userId, investmentAccounts.userId),
      gte(ledgerTransactions.createdAt, start), lt(ledgerTransactions.createdAt, end),
    ))
    .groupBy(investmentAccounts.phase, investmentAccounts.assetCode, investmentAccounts.tokenDecimals,
      investmentAccounts.network, investmentAccounts.tokenContract);
}
