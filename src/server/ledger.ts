import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, lt, notExists, or, sql } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import {
  auditLogs,
  businessRuleDecisions,
  businessRuleVersions,
  businessRules,
  binaryTreeSettings,
  depositRequests,
  depositRecords,
  simulatedDepositEvents,
  investmentAccountEvents,
  investmentAccounts,
  ledgerAccounts,
  ledgerPostings,
  ledgerTransactions,
  users,
} from "@/db/schema";
import { canApproveBusinessRule } from "@/lib/authorization";
import { isEligibleCrowdfundingContribution } from "@/lib/contribution-rules";
import { cursorPageResult, PAGE_SIZE, pageOffset, parseCursor, type CursorDirection } from "@/lib/pagination";
import { isDepositEvidenceWorkflowReady, isDepositVerificationAvailable } from "@/server/verification-providers";
import {
  assertBalancedPostings,
  reconcileLedgerRows,
  type LedgerPostingDraft,
} from "@/lib/ledger";

type PostingIdentity = {
  assetCode: string;
  tokenDecimals: number;
  network: string;
  tokenContract: string;
};

function accountCode(prefix: string, ownerId: string | null, identity: PostingIdentity) {
  const identityHash = createHash("sha256")
    .update(JSON.stringify([
      identity.assetCode,
      identity.tokenDecimals,
      identity.network,
      identity.tokenContract,
    ]))
    .digest("hex");
  return `${prefix}:${ownerId ?? "platform"}:${identityHash}`;
}

type DatabaseTransaction = Parameters<
  Parameters<AppDatabase["transaction"]>[0]
>[0];

export function areFinancialLedgerWritesEnabled() {
  return process.env.FINANCIAL_LEDGER_WRITES_ENABLED === "true" &&
    isDepositVerificationAvailable() && isDepositEvidenceWorkflowReady();
}

function requireFinancialLedgerWrites() {
  if (!areFinancialLedgerWritesEnabled()) {
    throw new Error("Financial ledger writes are disabled.");
  }
}

async function ensureAccount(
  tx: DatabaseTransaction,
  input: PostingIdentity & {
    code: string;
    label: string;
    accountType: "ASSET" | "LIABILITY";
    ownerUserId: string | null;
  },
) {
  await tx
    .insert(ledgerAccounts)
    .values({ id: randomUUID(), ...input })
    .onConflictDoNothing({ target: ledgerAccounts.code });
  const rows = await tx
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(eq(ledgerAccounts.code, input.code))
    .limit(1);
  if (!rows[0]) {
    throw new Error("The ledger account could not be created.");
  }
  return rows[0].id;
}

export async function postConfirmedDeposit(input: {
  depositRecordId: string;
  phase: "FOUNDING" | "CROWDFUNDING";
  actorUserId: string;
  reason: string;
}, database?: AppDatabase) {
  requireFinancialLedgerWrites();
  const db = database ?? getDb();
  return db.transaction(async (tx) => {
    const [actor] = await tx.select({ role: users.role, accountStatus: users.accountStatus })
      .from(users).where(eq(users.id, input.actorUserId)).for("share").limit(1);
    if (!actor || actor.role !== "admin" || actor.accountStatus !== "ACTIVE") {
      throw new Error("Active administrator required.");
    }
    if (input.phase !== "FOUNDING" && input.phase !== "CROWDFUNDING") {
      throw new Error("Invalid contribution phase.");
    }
    const depositRows = await tx
      .select()
      .from(depositRecords)
      .where(eq(depositRecords.id, input.depositRecordId))
      .for("update")
      .limit(1);
    const deposit = depositRows[0];
    if (
      !deposit ||
      deposit.status !== "CONFIRMED" ||
      !deposit.transactionHash ||
      !deposit.network ||
      !deposit.tokenContract ||
      deposit.tokenDecimals === null ||
      !deposit.senderAddress ||
      !deposit.receiverAddress
    ) {
      throw new Error(
        "Only independently confirmed deposits with complete chain evidence can be posted.",
      );
    }
    const [existing] = await tx.select({ id: ledgerTransactions.id, phase: investmentAccounts.phase })
      .from(ledgerTransactions)
      .leftJoin(investmentAccounts, eq(investmentAccounts.sourceTransactionId, ledgerTransactions.id))
      .where(and(
        eq(ledgerTransactions.sourceType, "deposit_record"),
        eq(ledgerTransactions.sourceId, deposit.id),
      )).limit(1);
    if (existing) {
      if (existing.phase !== input.phase) throw new Error("Deposit already posted for a different phase.");
      return { result: "DUPLICATE" as const, transactionId: null };
    }
    if (input.phase === "CROWDFUNDING" && !isEligibleCrowdfundingContribution({
      amountBaseUnits: deposit.amountBaseUnits,
      tokenDecimals: deposit.tokenDecimals,
      assetCode: deposit.assetCode,
    })) {
      throw new Error("Crowdfunding contribution must be 500 to 5000 USDT.");
    }

    const idempotencyKey = `confirmed-deposit:${deposit.id}`;
    const transactionId = randomUUID();
    const created = await tx
      .insert(ledgerTransactions)
      .values({
        id: transactionId,
        eventType: "VERIFIED_DEPOSIT",
        status: "POSTED",
        idempotencyKey,
        sourceType: "deposit_record",
        sourceId: deposit.id,
        reason: input.reason,
        createdBy: input.actorUserId,
        verifiedBy: input.actorUserId,
        verifiedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: ledgerTransactions.id });
    if (!created[0]) {
      return { result: "DUPLICATE" as const, transactionId: null };
    }

    const identity = {
      assetCode: deposit.assetCode,
      tokenDecimals: deposit.tokenDecimals,
      network: deposit.network,
      tokenContract: deposit.tokenContract,
    };
    const platformAccountId = await ensureAccount(tx, {
      ...identity,
      code: accountCode("custody", null, identity),
      label: "Platform custody",
      accountType: "ASSET",
      ownerUserId: null,
    });
    const memberAccountId = await ensureAccount(tx, {
      ...identity,
      code: accountCode("member-principal", deposit.userId, identity),
      label: "Member principal",
      accountType: "LIABILITY",
      ownerUserId: deposit.userId,
    });
    const postingDrafts: LedgerPostingDraft[] = [
      {
        accountId: platformAccountId,
        direction: "DEBIT",
        amountBaseUnits: deposit.amountBaseUnits,
        ...identity,
      },
      {
        accountId: memberAccountId,
        direction: "CREDIT",
        amountBaseUnits: deposit.amountBaseUnits,
        ...identity,
      },
    ];
    assertBalancedPostings(postingDrafts);
    await tx.insert(ledgerPostings).values(
      postingDrafts.map((posting) => ({
        id: randomUUID(),
        transactionId,
        ...posting,
      })),
    );

    const investmentAccountId = randomUUID();
    await tx.insert(investmentAccounts).values({
      id: investmentAccountId,
      userId: deposit.userId,
      phase: input.phase,
      principalBaseUnits: deposit.amountBaseUnits,
      ...identity,
      sourceTransactionId: transactionId,
      status: "PENDING_RULES",
    });
    await tx.insert(investmentAccountEvents).values({
      id: randomUUID(),
      investmentAccountId,
      action: "CREATED",
      status: "PENDING_RULES",
      actorUserId: input.actorUserId,
      reason: input.reason,
    });
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: input.actorUserId,
      action: "VERIFIED_DEPOSIT_POSTED",
      targetType: "ledger_transaction",
      targetId: transactionId,
      metadata: {
        depositRecordId: deposit.id,
        investmentAccountId,
        phase: input.phase,
        reason: input.reason,
      },
    });

    return { result: "POSTED" as const, transactionId };
  });
}

export async function recordManualAdjustment(input: {
  debitAccountId: string;
  creditAccountId: string;
  amountBaseUnits: string;
  reference: string;
  reason: string;
  idempotencyKey: string;
  actorUserId: string;
}) {
  requireFinancialLedgerWrites();
  const db = getDb();
  return db.transaction(async (tx) => {
    const accounts = await tx
      .select()
      .from(ledgerAccounts)
      .where(
        inArray(ledgerAccounts.id, [
          input.debitAccountId,
          input.creditAccountId,
        ]),
      );
    const debitAccount = accounts.find(
      (account) => account.id === input.debitAccountId,
    );
    const creditAccount = accounts.find(
      (account) => account.id === input.creditAccountId,
    );
    if (
      !debitAccount ||
      !creditAccount ||
      debitAccount.id === creditAccount.id ||
      debitAccount.assetCode !== creditAccount.assetCode ||
      debitAccount.tokenDecimals !== creditAccount.tokenDecimals ||
      debitAccount.network !== creditAccount.network ||
      debitAccount.tokenContract !== creditAccount.tokenContract
    ) {
      throw new Error("Select two distinct accounts with the same token identity.");
    }

    const id = randomUUID();
    const inserted = await tx
      .insert(ledgerTransactions)
      .values({
        id,
        eventType: "MANUAL_ADJUSTMENT",
        status: "POSTED",
        idempotencyKey: input.idempotencyKey,
        sourceType: "manual_adjustment",
        sourceId: input.reference,
        reason: input.reason,
        createdBy: input.actorUserId,
        verifiedBy: input.actorUserId,
        verifiedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: ledgerTransactions.id });
    if (!inserted[0]) {
      return { result: "DUPLICATE" as const, transactionId: null };
    }

    const postingDrafts: LedgerPostingDraft[] = [
      {
        accountId: debitAccount.id,
        direction: "DEBIT",
        amountBaseUnits: input.amountBaseUnits,
        assetCode: debitAccount.assetCode,
        tokenDecimals: debitAccount.tokenDecimals,
        network: debitAccount.network,
        tokenContract: debitAccount.tokenContract,
      },
      {
        accountId: creditAccount.id,
        direction: "CREDIT",
        amountBaseUnits: input.amountBaseUnits,
        assetCode: creditAccount.assetCode,
        tokenDecimals: creditAccount.tokenDecimals,
        network: creditAccount.network,
        tokenContract: creditAccount.tokenContract,
      },
    ];
    assertBalancedPostings(postingDrafts);
    await tx.insert(ledgerPostings).values(
      postingDrafts.map((posting) => ({
        id: randomUUID(),
        transactionId: id,
        ...posting,
      })),
    );
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: input.actorUserId,
      action: "MANUAL_LEDGER_ADJUSTMENT_POSTED",
      targetType: "ledger_transaction",
      targetId: id,
      metadata: {
        reason: input.reason,
        reference: input.reference,
        debitAccountId: debitAccount.id,
        creditAccountId: creditAccount.id,
      },
    });
    return { result: "POSTED" as const, transactionId: id };
  });
}

export async function reverseManualAdjustment(input: {
  transactionId: string;
  actorUserId: string;
  reason: string;
}, database?: AppDatabase) {
  requireFinancialLedgerWrites();
  if (input.reason.trim().length < 10 || input.reason.length > 500) {
    throw new Error("A reason of 10 to 500 characters is required.");
  }
  const db = database ?? getDb();
  return db.transaction(async (tx) => {
    const [original] = await tx.select().from(ledgerTransactions)
      .where(eq(ledgerTransactions.id, input.transactionId))
      .for("update").limit(1);
    if (!original || original.eventType !== "MANUAL_ADJUSTMENT") {
      throw new Error("Only manual adjustments can be reversed.");
    }
    const [existing] = await tx.select({ id: ledgerTransactions.id }).from(ledgerTransactions)
      .where(and(eq(ledgerTransactions.sourceType, "ledger_transaction"), eq(ledgerTransactions.sourceId, original.id)))
      .limit(1);
    if (existing) return { result: "DUPLICATE" as const, transactionId: existing.id };
    const postings = await tx.select().from(ledgerPostings)
      .where(eq(ledgerPostings.transactionId, original.id));
    const reversed: LedgerPostingDraft[] = postings.map((posting) => ({
      accountId: posting.accountId,
      direction: posting.direction === "DEBIT" ? "CREDIT" : "DEBIT",
      amountBaseUnits: posting.amountBaseUnits,
      assetCode: posting.assetCode,
      tokenDecimals: posting.tokenDecimals,
      network: posting.network,
      tokenContract: posting.tokenContract,
    }));
    assertBalancedPostings(reversed);
    const transactionId = randomUUID();
    await tx.insert(ledgerTransactions).values({
      id: transactionId, eventType: "REVERSAL",
      idempotencyKey: `reversal:${original.id}`,
      sourceType: "ledger_transaction", sourceId: original.id,
      reason: input.reason, createdBy: input.actorUserId, verifiedBy: input.actorUserId,
      verifiedAt: new Date(),
    });
    await tx.insert(ledgerPostings).values(reversed.map((posting) => ({
      ...posting, id: randomUUID(), transactionId,
    })));
    await tx.insert(auditLogs).values({
      id: randomUUID(), actorUserId: input.actorUserId,
      action: "MANUAL_LEDGER_ADJUSTMENT_REVERSED",
      targetType: "ledger_transaction", targetId: transactionId,
      metadata: { originalTransactionId: original.id, reason: input.reason },
    });
    return { result: "REVERSED" as const, transactionId };
  });
}

export async function getMemberInvestmentAccounts(
  userId: string,
  database: AppDatabase = getDb(),
  cursorValue?: unknown,
  direction: CursorDirection = "next",
) {
  const cursor = parseCursor(cursorValue);
  const memberFilters = [
    eq(investmentAccounts.userId, userId),
    eq(ledgerTransactions.status, "POSTED"),
    eq(ledgerTransactions.eventType, "VERIFIED_DEPOSIT"),
    eq(ledgerTransactions.sourceType, "deposit_record"),
    eq(depositRecords.userId, userId),
    eq(depositRecords.status, "CONFIRMED"),
  ];
  if (cursor) {
    memberFilters.push(or(
      direction === "next"
        ? lt(investmentAccounts.createdAt, cursor.createdAt)
        : gt(investmentAccounts.createdAt, cursor.createdAt),
      and(
        eq(investmentAccounts.createdAt, cursor.createdAt),
        direction === "next"
          ? lt(investmentAccounts.id, cursor.id)
          : gt(investmentAccounts.id, cursor.id),
      ),
    )!);
  }
  const fetched = await database
    .select({
      id: investmentAccounts.id,
      phase: investmentAccounts.phase,
      principalBaseUnits: investmentAccounts.principalBaseUnits,
      assetCode: investmentAccounts.assetCode,
      tokenDecimals: investmentAccounts.tokenDecimals,
      network: investmentAccounts.network,
      tokenContract: investmentAccounts.tokenContract,
      status: investmentAccounts.status,
      createdAt: investmentAccounts.createdAt,
      transactionHash: depositRecords.transactionHash,
    })
    .from(investmentAccounts)
    .innerJoin(
      ledgerTransactions,
      eq(investmentAccounts.sourceTransactionId, ledgerTransactions.id),
    )
    .leftJoin(
      depositRecords,
      eq(ledgerTransactions.sourceId, depositRecords.id),
    )
    .where(and(...memberFilters))
    .orderBy(
      direction === "previous" ? asc(investmentAccounts.createdAt) : desc(investmentAccounts.createdAt),
      direction === "previous" ? asc(investmentAccounts.id) : desc(investmentAccounts.id),
    )
    .limit(PAGE_SIZE + 1);
  const page = cursorPageResult(fetched, direction, Boolean(cursor));
  const records = page.items;
  const [events, capRows] = await Promise.all([
    records.length ? database
    .select({
      investmentAccountId: investmentAccountEvents.investmentAccountId,
      action: investmentAccountEvents.action,
      status: investmentAccountEvents.status,
      createdAt: investmentAccountEvents.createdAt,
    })
    .from(investmentAccountEvents)
    .where(
      inArray(
        investmentAccountEvents.investmentAccountId,
        records.map((record) => record.id),
      ),
    )
    .orderBy(desc(investmentAccountEvents.createdAt)) : Promise.resolve([]),
    database.select({
      assetCode: investmentAccounts.assetCode,
      tokenDecimals: investmentAccounts.tokenDecimals,
      network: investmentAccounts.network,
      tokenContract: investmentAccounts.tokenContract,
      selfInvestmentBaseUnits: sql<string>`sum(${investmentAccounts.principalBaseUnits})::text`,
    }).from(investmentAccounts)
      .innerJoin(ledgerTransactions, eq(investmentAccounts.sourceTransactionId, ledgerTransactions.id))
      .innerJoin(depositRecords, eq(ledgerTransactions.sourceId, depositRecords.id))
      .where(and(
        eq(investmentAccounts.userId, userId),
        eq(investmentAccounts.phase, "CROWDFUNDING"),
        eq(ledgerTransactions.status, "POSTED"),
        eq(ledgerTransactions.eventType, "VERIFIED_DEPOSIT"),
        eq(ledgerTransactions.sourceType, "deposit_record"),
        eq(depositRecords.userId, userId),
        eq(depositRecords.status, "CONFIRMED"),
        sql`${investmentAccounts.principalBaseUnits} BETWEEN 500 * power(10::numeric, ${investmentAccounts.tokenDecimals}) AND 5000 * power(10::numeric, ${investmentAccounts.tokenDecimals})`,
      ))
      .groupBy(investmentAccounts.assetCode, investmentAccounts.tokenDecimals, investmentAccounts.network, investmentAccounts.tokenContract),
  ]);
  return {
    ...page,
    items: records.map((record) => ({
    ...record,
    events: events.filter(
      (event) => event.investmentAccountId === record.id,
    ),
    })),
    capBases: capRows.map((row) => ({
      ...row,
      capBaseUnits: (BigInt(row.selfInvestmentBaseUnits) * 3n).toString(),
    })),
  };
}

export async function getMemberLedgerPostings(userId: string, database?: AppDatabase, page = 1) {
  const rows = await (database ?? getDb()).select({
    id: ledgerPostings.id,
    transactionId: ledgerTransactions.id,
    eventType: ledgerTransactions.eventType,
    sourceType: ledgerTransactions.sourceType,
    sourceId: ledgerTransactions.sourceId,
    status: ledgerTransactions.status,
    transactionCreatedAt: ledgerTransactions.createdAt,
    createdAt: ledgerPostings.createdAt,
    direction: ledgerPostings.direction,
    amountBaseUnits: ledgerPostings.amountBaseUnits,
    assetCode: ledgerPostings.assetCode,
    tokenDecimals: ledgerPostings.tokenDecimals,
    network: ledgerPostings.network,
    tokenContract: ledgerPostings.tokenContract,
  }).from(ledgerPostings)
    .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, ledgerPostings.accountId))
    .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerPostings.transactionId))
    .where(eq(ledgerAccounts.ownerUserId, userId))
    .orderBy(desc(ledgerPostings.createdAt), desc(ledgerPostings.id))
    .limit(PAGE_SIZE + 1).offset(pageOffset(page));
  return rows.map(({ sourceType, sourceId, ...row }) => ({
    ...row,
    originalTransactionId: row.eventType === "REVERSAL" && sourceType === "ledger_transaction"
      ? sourceId
      : null,
  }));
}

export async function getAdminContributionHistory(database?: AppDatabase, page = 1) {
  return (database ?? getDb()).select({
    id: investmentAccounts.id,
    userName: users.name,
    phase: investmentAccounts.phase,
    principalBaseUnits: investmentAccounts.principalBaseUnits,
    assetCode: investmentAccounts.assetCode,
    tokenDecimals: investmentAccounts.tokenDecimals,
    network: investmentAccounts.network,
    tokenContract: investmentAccounts.tokenContract,
    status: investmentAccounts.status,
    transactionHash: depositRecords.transactionHash,
    depositRecordId: depositRecords.id,
    ledgerTransactionId: ledgerTransactions.id,
    createdAt: investmentAccounts.createdAt,
  }).from(investmentAccounts)
    .innerJoin(users, eq(users.id, investmentAccounts.userId))
    .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, investmentAccounts.sourceTransactionId))
    .innerJoin(depositRecords, eq(depositRecords.id, ledgerTransactions.sourceId))
    .where(and(
      eq(ledgerTransactions.status, "POSTED"),
      eq(ledgerTransactions.eventType, "VERIFIED_DEPOSIT"),
      eq(ledgerTransactions.sourceType, "deposit_record"),
      eq(depositRecords.status, "CONFIRMED"),
      eq(depositRecords.userId, users.id),
    ))
    .orderBy(desc(investmentAccounts.createdAt), desc(investmentAccounts.id))
    .limit(PAGE_SIZE + 1).offset(pageOffset(page));
}

export async function getAdminLedgerAccounts(database?: AppDatabase) {
  return (database ?? getDb())
    .select({
      id: ledgerAccounts.id,
      label: ledgerAccounts.label,
      accountType: ledgerAccounts.accountType,
      ownerUserId: ledgerAccounts.ownerUserId,
      ownerName: users.name,
      assetCode: ledgerAccounts.assetCode,
      tokenDecimals: ledgerAccounts.tokenDecimals,
      network: ledgerAccounts.network,
      tokenContract: ledgerAccounts.tokenContract,
    })
    .from(ledgerAccounts)
    .leftJoin(users, eq(ledgerAccounts.ownerUserId, users.id))
    .orderBy(ledgerAccounts.code);
}

export async function getAdminDoubleEntryLedger(database?: AppDatabase, page = 1) {
  const db = database ?? getDb();
  const transactions = await db.select().from(ledgerTransactions)
    .orderBy(desc(ledgerTransactions.createdAt), desc(ledgerTransactions.id))
    .limit(PAGE_SIZE + 1).offset(pageOffset(page));
  const [postings, accounts] = await Promise.all([
    transactions.length
      ? db.select().from(ledgerPostings)
        .where(inArray(ledgerPostings.transactionId, transactions.map((transaction) => transaction.id)))
        .orderBy(desc(ledgerPostings.createdAt), desc(ledgerPostings.id))
      : Promise.resolve([]),
    getAdminLedgerAccounts(db),
  ]);
  const postingsByTransaction = new Map<string, typeof postings>();
  for (const posting of postings) {
    const rows = postingsByTransaction.get(posting.transactionId) ?? [];
    rows.push(posting);
    postingsByTransaction.set(posting.transactionId, rows);
  }
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  return transactions.map((transaction) => ({
    ...transaction,
    postings: (postingsByTransaction.get(transaction.id) ?? []).map((posting) => ({
      ...posting,
      account: accountsById.get(posting.accountId),
    })),
  }));
}

export async function getBinaryTreeSettings() {
  const rows = await getDb().select().from(binaryTreeSettings).limit(1);
  return rows[0] ?? null;
}

export async function getConfirmedDepositsPendingLedger(page = 1) {
  const db = getDb();
  return db
    .select({
      id: depositRecords.id,
      userName: users.name,
      email: users.email,
      amountBaseUnits: depositRecords.amountBaseUnits,
      assetCode: depositRecords.assetCode,
      tokenDecimals: depositRecords.tokenDecimals,
      network: depositRecords.network,
      tokenContract: depositRecords.tokenContract,
      transactionHash: depositRecords.transactionHash,
      updatedAt: depositRecords.updatedAt,
      createdAt: depositRecords.createdAt,
    })
    .from(depositRecords)
    .innerJoin(users, eq(depositRecords.userId, users.id))
    .where(
      and(
        eq(depositRecords.status, "CONFIRMED"),
        notExists(
          db
            .select({ id: ledgerTransactions.id })
            .from(ledgerTransactions)
            .where(
              and(
                eq(ledgerTransactions.sourceType, "deposit_record"),
                eq(ledgerTransactions.sourceId, depositRecords.id),
              ),
            ),
        ),
      ),
    )
    .orderBy(desc(depositRecords.createdAt), desc(depositRecords.id))
    .limit(PAGE_SIZE + 1).offset(pageOffset(page));
}

export async function getLedgerReconciliation(db: AppDatabase = getDb()) {
  const [
    transactions,
    postings,
    accounts,
    deposits,
    investmentAccountsWithSources,
    simulatedRequests,
    simulatedEvents,
  ] = await Promise.all([
    db.select().from(ledgerTransactions),
    db.select().from(ledgerPostings),
    db.select().from(ledgerAccounts),
    db.select().from(depositRecords),
    db
      .select({
        id: investmentAccounts.id,
        sourceTransactionId: investmentAccounts.sourceTransactionId,
        userId: investmentAccounts.userId,
        principalBaseUnits: investmentAccounts.principalBaseUnits,
        assetCode: investmentAccounts.assetCode,
        tokenDecimals: investmentAccounts.tokenDecimals,
        network: investmentAccounts.network,
        tokenContract: investmentAccounts.tokenContract,
        sourceType: ledgerTransactions.eventType,
        sourceStatus: ledgerTransactions.status,
        sourceRecordType: ledgerTransactions.sourceType,
        sourceRecordId: ledgerTransactions.sourceId,
      })
      .from(investmentAccounts)
      .leftJoin(
        ledgerTransactions,
        eq(investmentAccounts.sourceTransactionId, ledgerTransactions.id),
      ),
    db.select().from(depositRequests),
    db.select().from(simulatedDepositEvents),
  ]);
  return reconcileLedgerRows({
    transactions,
    postings,
    accounts,
    deposits,
    simulatedRequests,
    simulatedEvents,
    investmentAccounts: investmentAccountsWithSources,
  });
}

export async function getBusinessRuleApprovalData() {
  const db = getDb();
  const [rules, versions, decisions] = await Promise.all([
    db.select().from(businessRules).orderBy(businessRules.sortOrder),
    db
      .select()
      .from(businessRuleVersions)
      .orderBy(desc(businessRuleVersions.createdAt)),
    db
      .select({
        versionId: businessRuleDecisions.versionId,
        approverUserId: businessRuleDecisions.approverUserId,
        decision: businessRuleDecisions.decision,
        approverName: users.name,
        approverEmail: users.email,
        reason: businessRuleDecisions.reason,
        decidedAt: businessRuleDecisions.decidedAt,
      })
      .from(businessRuleDecisions)
      .leftJoin(users, eq(businessRuleDecisions.approverUserId, users.id))
      .orderBy(desc(businessRuleDecisions.decidedAt)),
  ]);
  const personIds = [
    ...new Set([
      ...versions.map((version) => version.proposedBy),
      ...decisions.map((decision) => decision.approverUserId),
    ]),
  ];
  const people =
    personIds.length > 0
      ? await db
          .select({ id: users.id, name: users.name, email: users.email })
          .from(users)
          .where(inArray(users.id, personIds))
      : [];
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const decisionsByVersion = new Map(
    decisions.map((decision) => [decision.versionId, decision]),
  );
  return {
    rules,
    versions: versions.map((version) => ({
      ...version,
      proposer: peopleById.get(version.proposedBy) ?? null,
      decision: decisionsByVersion.get(version.id) ?? null,
    })),
  };
}

export async function proposeBusinessRuleVersion(input: {
  ruleId: string;
  value: string;
  status: "CONFIRMED" | "PENDING_CLARIFICATION" | "DISABLED_PENDING_APPROVAL";
  note: string;
  reason: string;
  actorUserId: string;
}) {
  if (input.status === "CONFIRMED" && process.env.BUSINESS_RULE_APPROVALS_ENABLED !== "true") {
    throw new Error("Confirmed rule proposals are disabled pending owner approval.");
  }
  const db = getDb();
  return db.transaction(async (tx) => {
    const currentRows = await tx
      .select({
        version: businessRules.version,
        label: businessRules.label,
      })
      .from(businessRules)
      .where(eq(businessRules.id, input.ruleId))
      .for("update")
      .limit(1);
    const current = currentRows[0];
    if (!current) {
      throw new Error("Business rule not found.");
    }
    const latestVersions = await tx
      .select({ version: businessRuleVersions.version })
      .from(businessRuleVersions)
      .where(eq(businessRuleVersions.ruleId, input.ruleId))
      .orderBy(desc(businessRuleVersions.version))
      .limit(1);
    const version =
      Math.max(current.version, latestVersions[0]?.version ?? 0) + 1;
    const versionId = randomUUID();
    await tx.insert(businessRuleVersions).values({
      id: versionId,
      ruleId: input.ruleId,
      version,
      label: current.label,
      value: input.value,
      status: input.status,
      note: input.note || null,
      reason: input.reason,
      proposedBy: input.actorUserId,
    });
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: input.actorUserId,
      action: "BUSINESS_RULE_VERSION_PROPOSED",
      targetType: "business_rule_version",
      targetId: versionId,
      metadata: { ruleId: input.ruleId, version, reason: input.reason },
    });
    return { versionId, version };
  });
}

export async function decideBusinessRuleVersion(input: {
  versionId: string;
  decision: "APPROVED" | "REJECTED";
  reason: string;
  actorUserId: string;
}) {
  if (
    input.decision === "APPROVED" &&
    process.env.BUSINESS_RULE_APPROVALS_ENABLED !== "true"
  ) {
    throw new Error("Business rule approvals are disabled pending owner approval.");
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const versionRows = await tx
      .select()
      .from(businessRuleVersions)
      .where(eq(businessRuleVersions.id, input.versionId))
      .for("update")
      .limit(1);
    const version = versionRows[0];
    if (!version) {
      throw new Error("Business rule version not found.");
    }
    const existingDecision = await tx
      .select({ id: businessRuleDecisions.id })
      .from(businessRuleDecisions)
      .where(eq(businessRuleDecisions.versionId, version.id))
      .limit(1);
    if (existingDecision[0]) {
      throw new Error("This business rule version already has a decision.");
    }
    if (input.decision === "APPROVED") {
      const currentRules = await tx
        .select({ version: businessRules.version })
        .from(businessRules)
        .where(eq(businessRules.id, version.ruleId))
        .for("update")
        .limit(1);
      if (!currentRules[0] || version.version <= currentRules[0].version) {
        throw new Error("Only a newer pending rule version can be approved.");
      }
      if (
        !canApproveBusinessRule(
          input.actorUserId,
          version.proposedBy,
          process.env.BUSINESS_RULE_APPROVALS_ENABLED === "true",
        )
      ) {
        throw new Error("A rule proposer cannot approve their own proposal.");
      }
    }
    await tx.insert(businessRuleDecisions).values({
      id: randomUUID(),
      versionId: version.id,
      decision: input.decision,
      approverUserId: input.actorUserId,
      reason: input.reason,
    });
    if (input.decision === "APPROVED") {
      await tx
        .update(businessRules)
        .set({
          label: version.label,
          value: version.value,
          status: version.status,
          note: version.note,
          version: version.version,
          updatedAt: new Date(),
        })
        .where(eq(businessRules.id, version.ruleId));
    }
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: input.actorUserId,
      action: `BUSINESS_RULE_VERSION_${input.decision}`,
      targetType: "business_rule_version",
      targetId: version.id,
      metadata: { ruleId: version.ruleId, version: version.version, reason: input.reason },
    });
    return { versionId: version.id, decision: input.decision };
  });
}
