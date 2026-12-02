import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, lt, or, type SQL } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import {
  auditLogs,
  depositRequestEvents,
  depositRequests,
  ledgerAccounts,
  ledgerPostings,
  ledgerTransactions,
  simulatedDepositEvents,
  users,
} from "@/db/schema";
import {
  canTransitionDepositRequest,
  getSimulationEventRejectionReason,
  matchesStoredSimulationEvent,
  SIMULATION_ASSET_CODE,
  SIMULATION_DECIMALS,
  SIMULATION_NETWORK,
  SIMULATION_TOKEN_CONTRACT,
  type SimulatedDepositEvent,
} from "@/lib/deposit-simulation";
import { assertBalancedPostings } from "@/lib/ledger";
import { getSimulatedDepositProvider } from "./simulated-deposit-provider";
import { cursorPageResult, PAGE_SIZE, parseCursor, type CursorDirection } from "@/lib/pagination";

type DatabaseTransaction = Parameters<
  Parameters<AppDatabase["transaction"]>[0]
>[0];

function simulationAccountCode(prefix: string, ownerId: string | null) {
  const identity = createHash("sha256")
    .update(
      JSON.stringify([
        SIMULATION_ASSET_CODE,
        SIMULATION_DECIMALS,
        SIMULATION_NETWORK,
        SIMULATION_TOKEN_CONTRACT,
      ]),
    )
    .digest("hex");
  return `${prefix}:${ownerId ?? "platform"}:${identity}`;
}

export function isSimulatedDepositWorkflowAvailable() {
  return getSimulatedDepositProvider() !== null;
}

export async function createMemberDepositRequest(input: {
  userId: string;
  amountBaseUnits: string;
}) {
  if (!isSimulatedDepositWorkflowAvailable()) {
    throw new Error("Simulation-only deposit requests are unavailable in this runtime.");
  }
  const db = getDb();
  const id = randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(depositRequests).values({
      id,
      userId: input.userId,
      amountBaseUnits: input.amountBaseUnits,
      simulationDecimals: SIMULATION_DECIMALS,
      assetCode: SIMULATION_ASSET_CODE,
      status: "REQUESTED",
      simulationOnly: true,
    });
    await tx.insert(depositRequestEvents).values({
      id: randomUUID(),
      depositRequestId: id,
      eventType: "REQUEST_CREATED",
      fromStatus: null,
      toStatus: "REQUESTED",
      actorUserId: input.userId,
      reason: "Member created a simulation-only deposit request.",
    });
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: input.userId,
      action: "SIMULATED_DEPOSIT_REQUEST_CREATED",
      targetType: "deposit_request",
      targetId: id,
      metadata: { simulationOnly: true },
    });
  });
  return id;
}

async function recordStateChange(
  tx: DatabaseTransaction,
  input: {
    requestId: string;
    fromStatus: typeof depositRequests.$inferSelect.status;
    toStatus: typeof depositRequests.$inferSelect.status;
    actorUserId: string;
    reason: string;
    eventType: string;
    providerEventId?: string;
  },
) {
  if (!canTransitionDepositRequest(input.fromStatus, input.toStatus)) {
    throw new Error("That deposit request status transition is not permitted.");
  }
  await tx
    .update(depositRequests)
    .set({ status: input.toStatus, updatedAt: new Date() })
    .where(
      and(
        eq(depositRequests.id, input.requestId),
        eq(depositRequests.status, input.fromStatus),
      ),
    );
  await tx.insert(depositRequestEvents).values({
    id: randomUUID(),
    depositRequestId: input.requestId,
    eventType: input.eventType,
    fromStatus: input.fromStatus,
    toStatus: input.toStatus,
    actorUserId: input.actorUserId,
    providerEventId: input.providerEventId ?? null,
    reason: input.reason,
  });
  await tx.insert(auditLogs).values({
    id: randomUUID(),
    actorUserId: input.actorUserId,
    action: input.eventType,
    targetType: "deposit_request",
    targetId: input.requestId,
    metadata: {
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      reason: input.reason,
      ...(input.providerEventId ? { providerEventId: input.providerEventId } : {}),
    },
  });
}

export async function cancelMemberDepositRequest(input: {
  requestId: string;
  userId: string;
}) {
  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(depositRequests)
      .where(eq(depositRequests.id, input.requestId))
      .for("update")
      .limit(1);
    const request = rows[0];
    if (!request || request.userId !== input.userId) {
      return "NOT_FOUND" as const;
    }
    if (
      request.status !== "REQUESTED" &&
      request.status !== "PENDING_VERIFICATION"
    ) {
      return "NOT_CANCELLABLE" as const;
    }
    await recordStateChange(tx, {
      requestId: request.id,
      fromStatus: request.status,
      toStatus: "CANCELLED",
      actorUserId: input.userId,
      reason: "Member cancelled the simulation-only deposit request.",
      eventType: "DEPOSIT_REQUEST_CANCELLED",
    });
    return "CANCELLED" as const;
  });
}

export async function getMemberDepositRequests(
  userId: string,
  cursorValue?: unknown,
  direction: CursorDirection = "next",
  database: AppDatabase = getDb(),
) {
  const cursor = parseCursor(cursorValue);
  const filters = [eq(depositRequests.userId, userId)];
  if (cursor) filters.push(or(
    direction === "next"
      ? lt(depositRequests.createdAt, cursor.createdAt)
      : gt(depositRequests.createdAt, cursor.createdAt),
    and(
      eq(depositRequests.createdAt, cursor.createdAt),
      direction === "next"
        ? lt(depositRequests.id, cursor.id)
        : gt(depositRequests.id, cursor.id),
    ),
  )!);
  const fetched = await database
    .select()
    .from(depositRequests)
    .where(and(...filters))
    .orderBy(
      direction === "previous" ? asc(depositRequests.createdAt) : desc(depositRequests.createdAt),
      direction === "previous" ? asc(depositRequests.id) : desc(depositRequests.id),
    )
    .limit(PAGE_SIZE + 1);
  const page = cursorPageResult(fetched, direction, Boolean(cursor));
  const requests = page.items;
  if (requests.length === 0) {
    return { ...page, items: [] };
  }
  const requestIds = requests.map((request) => request.id);
  const [events, verificationEvents] = await Promise.all([
    database
      .select()
      .from(depositRequestEvents)
      .where(inArray(depositRequestEvents.depositRequestId, requestIds))
      .orderBy(desc(depositRequestEvents.createdAt)),
    database
      .select()
      .from(simulatedDepositEvents)
      .where(inArray(simulatedDepositEvents.depositRequestId, requestIds))
      .orderBy(desc(simulatedDepositEvents.createdAt)),
  ]);
  const items = requests.map((request) => ({
    ...request,
    events: events.filter((event) => event.depositRequestId === request.id),
    verificationEvents: verificationEvents.filter(
      (event) => event.depositRequestId === request.id,
    ),
  }));
  return { ...page, items };
}

async function queueRequestForSimulation(requestId: string, actorUserId: string) {
  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(depositRequests)
      .where(eq(depositRequests.id, requestId))
      .for("update")
      .limit(1);
    const request = rows[0];
    if (!request) {
      throw new Error("Deposit request not found.");
    }
    if (request.status === "VERIFIED") {
      return { result: "ALREADY_VERIFIED" as const, request };
    }
    if (request.status === "REQUESTED") {
      await recordStateChange(tx, {
        requestId: request.id,
        fromStatus: "REQUESTED",
        toStatus: "PENDING_VERIFICATION",
        actorUserId,
        reason: "Admin queued a development-only synthetic verification.",
        eventType: "SIMULATED_VERIFICATION_QUEUED",
      });
      return {
        result: "QUEUED" as const,
        request: { ...request, status: "PENDING_VERIFICATION" as const },
      };
    }
    if (request.status === "PENDING_VERIFICATION") {
      return { result: "QUEUED" as const, request };
    }
    throw new Error("Only requested or pending requests can be simulated.");
  });
}

async function ensureSimulationAccount(
  tx: DatabaseTransaction,
  input: {
    accountType: "ASSET" | "LIABILITY";
    ownerUserId: string | null;
    code: string;
    label: string;
  },
) {
  await tx
    .insert(ledgerAccounts)
    .values({
      id: randomUUID(),
      ...input,
      assetCode: SIMULATION_ASSET_CODE,
      tokenDecimals: SIMULATION_DECIMALS,
      network: SIMULATION_NETWORK,
      tokenContract: SIMULATION_TOKEN_CONTRACT,
    })
    .onConflictDoNothing({ target: ledgerAccounts.code });
  const account = await tx
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(eq(ledgerAccounts.code, input.code))
    .limit(1);
  if (!account[0]) {
    throw new Error("Simulation ledger account could not be created.");
  }
  return account[0].id;
}

async function insertSimulationEvent(
  tx: DatabaseTransaction,
  event: SimulatedDepositEvent,
  values: {
    signatureVerified: boolean;
    result: "ACCEPTED" | "REJECTED";
    resultReason: string;
  },
) {
  const inserted = await tx
    .insert(simulatedDepositEvents)
    .values({
      id: randomUUID(),
      depositRequestId: event.depositRequestId,
      providerEventId: event.providerEventId,
      transactionHash: event.transactionHash,
      amountBaseUnits: event.amountBaseUnits,
      assetCode: event.assetCode,
      tokenDecimals: event.tokenDecimals,
      network: event.network,
      tokenContract: event.tokenContract,
      senderAddress: event.senderAddress,
      receiverAddress: event.receiverAddress,
      signature: event.signature,
      ...values,
    })
    .onConflictDoNothing()
    .returning({ id: simulatedDepositEvents.id });
  if (inserted[0]) {
    return { result: "INSERTED" as const };
  }
  const collisions = await tx
    .select()
    .from(simulatedDepositEvents)
    .where(
      or(
        eq(simulatedDepositEvents.providerEventId, event.providerEventId),
        eq(simulatedDepositEvents.transactionHash, event.transactionHash),
      ),
    )
    .limit(1);
  const collision = collisions[0];
  if (collision && matchesStoredSimulationEvent(collision, event)) {
    return { result: "DUPLICATE" as const };
  }
  return { result: "CONFLICT" as const };
}

async function processSimulationEvent(
  event: SimulatedDepositEvent,
  actorUserId: string,
  verifyEvent: (event: SimulatedDepositEvent) => boolean,
) {
  const signatureVerified = verifyEvent(event);
  const db = getDb();
  return db.transaction(async (tx) => {
    const requestRows = await tx
      .select()
      .from(depositRequests)
      .where(eq(depositRequests.id, event.depositRequestId))
      .for("update")
      .limit(1);
    const request = requestRows[0];
    if (!request || !request.simulationOnly) {
      throw new Error("Simulation request not found.");
    }
    if (request.status === "VERIFIED") {
      return "ALREADY_VERIFIED" as const;
    }
    if (request.status !== "PENDING_VERIFICATION") {
      throw new Error("Deposit request is not pending verification.");
    }

    const existing = await tx
      .select()
      .from(simulatedDepositEvents)
      .where(
        or(
          eq(simulatedDepositEvents.providerEventId, event.providerEventId),
          eq(simulatedDepositEvents.transactionHash, event.transactionHash),
        ),
      )
      .limit(1);
    const existingEvent = existing[0];
    if (existingEvent) {
      const samePayload =
        signatureVerified && matchesStoredSimulationEvent(existingEvent, event);
      if (samePayload) {
        return "DUPLICATE" as const;
      }
      await recordStateChange(tx, {
        requestId: request.id,
        fromStatus: "PENDING_VERIFICATION",
        toStatus: "UNDER_REVIEW",
        actorUserId,
        reason: "Conflicting simulated provider event identifiers or transaction data.",
        eventType: "SIMULATED_EVENT_CONFLICT",
        providerEventId: event.providerEventId,
      });
      return "CONFLICT" as const;
    }

    const rejectionReason = signatureVerified
      ? getSimulationEventRejectionReason(event, request)
      : "Simulation event authenticity check failed.";
    if (rejectionReason) {
      const recordResult = await insertSimulationEvent(tx, event, {
        signatureVerified,
        result: "REJECTED",
        resultReason: rejectionReason,
      });
      if (recordResult.result !== "INSERTED") {
        await recordStateChange(tx, {
          requestId: request.id,
          fromStatus: "PENDING_VERIFICATION",
          toStatus: "UNDER_REVIEW",
          actorUserId,
          reason: "Conflicting simulated provider event identifiers or transaction data.",
          eventType: "SIMULATED_EVENT_CONFLICT",
          providerEventId: event.providerEventId,
        });
        return recordResult.result;
      }
      await recordStateChange(tx, {
        requestId: request.id,
        fromStatus: "PENDING_VERIFICATION",
        toStatus: "UNDER_REVIEW",
        actorUserId,
        reason: rejectionReason,
        eventType: "SIMULATED_EVENT_REJECTED",
        providerEventId: event.providerEventId,
      });
      return "REJECTED" as const;
    }

    const recordResult = await insertSimulationEvent(tx, event, {
      signatureVerified: true,
      result: "ACCEPTED",
      resultReason: "Authenticated by the development-only simulator.",
    });
    if (recordResult.result !== "INSERTED") {
      await recordStateChange(tx, {
        requestId: request.id,
        fromStatus: "PENDING_VERIFICATION",
        toStatus: "UNDER_REVIEW",
        actorUserId,
        reason: "Conflicting simulated provider event identifiers or transaction data.",
        eventType: "SIMULATED_EVENT_CONFLICT",
        providerEventId: event.providerEventId,
      });
      return recordResult.result;
    }

    const platformAccountId = await ensureSimulationAccount(tx, {
      code: simulationAccountCode("simulated-custody", null),
      label: "Simulation-only custody",
      accountType: "ASSET",
      ownerUserId: null,
    });
    const memberAccountId = await ensureSimulationAccount(tx, {
      code: simulationAccountCode("simulated-member", request.userId),
      label: "Simulation-only member deposit",
      accountType: "LIABILITY",
      ownerUserId: request.userId,
    });
    const transactionId = randomUUID();
    const postingDrafts = [
      {
        accountId: platformAccountId,
        direction: "DEBIT" as const,
        amountBaseUnits: event.amountBaseUnits,
        assetCode: event.assetCode,
        tokenDecimals: event.tokenDecimals,
        network: event.network,
        tokenContract: event.tokenContract,
      },
      {
        accountId: memberAccountId,
        direction: "CREDIT" as const,
        amountBaseUnits: event.amountBaseUnits,
        assetCode: event.assetCode,
        tokenDecimals: event.tokenDecimals,
        network: event.network,
        tokenContract: event.tokenContract,
      },
    ];
    assertBalancedPostings(postingDrafts);
    await tx.insert(ledgerTransactions).values({
      id: transactionId,
      eventType: "SIMULATED_DEPOSIT",
      status: "POSTED",
      idempotencyKey: `simulated-deposit:${event.providerEventId}`,
      sourceType: "simulated_deposit_request",
      sourceId: request.id,
      reason: "Simulation only: authenticated synthetic deposit event.",
      createdBy: actorUserId,
      verifiedBy: actorUserId,
      verifiedAt: new Date(event.occurredAt),
    });
    await tx.insert(ledgerPostings).values(
      postingDrafts.map((posting) => ({
        id: randomUUID(),
        transactionId,
        ...posting,
      })),
    );
    await tx
      .update(depositRequests)
      .set({
        status: "VERIFIED",
        ledgerTransactionId: transactionId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(depositRequests.id, request.id),
          eq(depositRequests.status, "PENDING_VERIFICATION"),
        ),
      );
    await tx.insert(depositRequestEvents).values({
      id: randomUUID(),
      depositRequestId: request.id,
      eventType: "SIMULATED_EVENT_VERIFIED",
      fromStatus: "PENDING_VERIFICATION",
      toStatus: "VERIFIED",
      actorUserId,
      providerEventId: event.providerEventId,
      reason: "Synthetic event accepted; a simulation-only ledger entry was recorded.",
    });
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId,
      action: "SIMULATED_DEPOSIT_LEDGER_POSTED",
      targetType: "deposit_request",
      targetId: request.id,
      metadata: {
        simulationOnly: true,
        providerEventId: event.providerEventId,
        transactionId,
      },
    });
    return "VERIFIED_AND_RECORDED" as const;
  });
}

export async function runSimulatedDepositVerification(input: {
  requestId: string;
  actorUserId: string;
}) {
  const provider = getSimulatedDepositProvider();
  if (!provider) {
    throw new Error("The development-only deposit simulator is unavailable.");
  }
  const queued = await queueRequestForSimulation(
    input.requestId,
    input.actorUserId,
  );
  if (queued.result === "ALREADY_VERIFIED") {
    return queued.result;
  }
  const event = provider.createEvent({
    depositRequestId: queued.request.id,
    amountBaseUnits: queued.request.amountBaseUnits,
  });
  return processSimulationEvent(event, input.actorUserId, provider.verifyEvent);
}

export async function reviewExceptionalDepositRequest(input: {
  requestId: string;
  actorUserId: string;
  status: "PENDING_VERIFICATION" | "REJECTED";
  reason: string;
}) {
  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(depositRequests)
      .where(eq(depositRequests.id, input.requestId))
      .for("update")
      .limit(1);
    const request = rows[0];
    if (!request || request.status !== "UNDER_REVIEW") {
      return false;
    }
    await recordStateChange(tx, {
      requestId: request.id,
      fromStatus: "UNDER_REVIEW",
      toStatus: input.status,
      actorUserId: input.actorUserId,
      reason: input.reason,
      eventType:
        input.status === "REJECTED"
          ? "ADMIN_REJECTED_DEPOSIT_REQUEST"
          : "ADMIN_REQUEUED_DEPOSIT_REQUEST",
    });
    return true;
  });
}

export async function getAdminDepositRequests(
  cursorValue?: unknown,
  direction: CursorDirection = "next",
  db: AppDatabase = getDb(),
) {
  const cursor = parseCursor(cursorValue);
  const filters: SQL[] = [];
  if (cursor) filters.push(or(
    direction === "next"
      ? lt(depositRequests.createdAt, cursor.createdAt)
      : gt(depositRequests.createdAt, cursor.createdAt),
    and(
      eq(depositRequests.createdAt, cursor.createdAt),
      direction === "next"
        ? lt(depositRequests.id, cursor.id)
        : gt(depositRequests.id, cursor.id),
    ),
  )!);
  const requests = await db
    .select({
      id: depositRequests.id,
      userId: depositRequests.userId,
      userName: users.name,
      email: users.email,
      amountBaseUnits: depositRequests.amountBaseUnits,
      simulationDecimals: depositRequests.simulationDecimals,
      assetCode: depositRequests.assetCode,
      status: depositRequests.status,
      simulationOnly: depositRequests.simulationOnly,
      ledgerTransactionId: depositRequests.ledgerTransactionId,
      createdAt: depositRequests.createdAt,
      updatedAt: depositRequests.updatedAt,
    })
    .from(depositRequests)
    .innerJoin(users, eq(depositRequests.userId, users.id))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(
      direction === "previous" ? asc(depositRequests.createdAt) : desc(depositRequests.createdAt),
      direction === "previous" ? asc(depositRequests.id) : desc(depositRequests.id),
    )
    .limit(PAGE_SIZE + 1);
  const page = cursorPageResult(requests, direction, Boolean(cursor));
  const visibleRequests = page.items;
  if (visibleRequests.length === 0) {
    return { ...page, items: [] };
  }
  const requestIds = visibleRequests.map((request) => request.id);
  const [events, verificationEvents] = await Promise.all([
    db
      .select()
      .from(depositRequestEvents)
      .where(inArray(depositRequestEvents.depositRequestId, requestIds))
      .orderBy(desc(depositRequestEvents.createdAt)),
    db
      .select()
      .from(simulatedDepositEvents)
      .where(inArray(simulatedDepositEvents.depositRequestId, requestIds))
      .orderBy(desc(simulatedDepositEvents.createdAt)),
  ]);
  const items = visibleRequests.map((request) => ({
    ...request,
    events: events.filter((event) => event.depositRequestId === request.id),
    verificationEvents: verificationEvents.filter(
      (event) => event.depositRequestId === request.id,
    ),
  }));
  return { ...page, items };
}
