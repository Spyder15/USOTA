import {
  boolean,
  bigint,
  check,
  type AnyPgColumn,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const kycStatusEnum = pgEnum("kyc_status", [
  "NOT_SUBMITTED",
  "REQUESTED",
  "UNDER_REVIEW",
  "APPROVED",
  "REJECTED",
]);

export const accountStatusEnum = pgEnum("account_status", [
  "ACTIVE",
  "SUSPENDED",
]);

export const submissionStatusEnum = pgEnum("kyc_submission_status", [
  "REQUESTED",
  "UNDER_REVIEW",
  "APPROVED",
  "REJECTED",
]);

export const ruleStatusEnum = pgEnum("business_rule_status", [
  "CONFIRMED",
  "PENDING_CLARIFICATION",
  "DISABLED_PENDING_APPROVAL",
]);

export const depositStatusEnum = pgEnum("deposit_status", [
  "PENDING",
  "CONFIRMED",
  "FAILED",
  "UNDER_REVIEW",
]);

export const depositRequestStatusEnum = pgEnum("deposit_request_status", [
  "REQUESTED",
  "PENDING_VERIFICATION",
  "UNDER_REVIEW",
  "VERIFIED",
  "REJECTED",
  "CANCELLED",
]);

export const simulatedDepositEventResultEnum = pgEnum(
  "simulated_deposit_event_result",
  ["ACCEPTED", "REJECTED", "CONFLICT"],
);

export const withdrawalStatusEnum = pgEnum("withdrawal_status", [
  "REQUESTED",
  "UNDER_REVIEW",
  "APPROVED",
  "REJECTED",
  "PAID",
]);

export const ledgerEntryTypeEnum = pgEnum("ledger_entry_type", [
  "DEPOSIT",
  "RETURN",
  "REFERRAL",
  "REWARD",
  "WITHDRAWAL",
  "ADJUSTMENT",
]);

export const ledgerEntryStatusEnum = pgEnum("ledger_entry_status", [
  "PENDING",
  "VERIFIED",
  "REVERSED",
]);

export const investmentPhaseEnum = pgEnum("investment_phase", [
  "FOUNDING",
  "CROWDFUNDING",
]);

export const investmentAccountStatusEnum = pgEnum(
  "investment_account_status",
  ["PENDING_RULES", "ACTIVE", "CLOSED"],
);

export const ledgerAccountTypeEnum = pgEnum("ledger_account_type", [
  "ASSET",
  "LIABILITY",
  "EQUITY",
  "REVENUE",
  "EXPENSE",
]);

export const ledgerDirectionEnum = pgEnum("ledger_direction", [
  "DEBIT",
  "CREDIT",
]);

export const ledgerTransactionTypeEnum = pgEnum("ledger_transaction_type", [
  "VERIFIED_DEPOSIT",
  "SIMULATED_DEPOSIT",
  "MANUAL_ADJUSTMENT",
  "REVERSAL",
]);

export const ledgerTransactionStatusEnum = pgEnum("ledger_transaction_status", [
  "POSTED",
]);

export const binaryLegEnum = pgEnum("binary_leg", ["LEFT", "RIGHT"]);

export const serviceRequestStatusEnum = pgEnum("service_request_status", [
  "SUBMITTED",
  "UNDER_REVIEW",
  "AWAITING_CLIENT_INFORMATION",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);

export const serviceRequestVisibilityEnum = pgEnum(
  "service_request_visibility",
  ["CLIENT", "INTERNAL"],
);

export const businessRuleDecisionEnum = pgEnum("business_rule_decision", [
  "APPROVED",
  "REJECTED",
]);

export const users = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("emailVerified").notNull().default(false),
    twoFactorEnabled: boolean("twoFactorEnabled").notNull().default(false),
    image: text("image"),
    role: text("role").notNull().default("user"),
    referralCode: text("referral_code").notNull().unique(),
    referredById: text("referred_by_id").references(
      (): AnyPgColumn => users.id,
      { onDelete: "set null" },
    ),
    accountStatus: accountStatusEnum("account_status")
      .notNull()
      .default("ACTIVE"),
    kycStatus: kycStatusEnum("kyc_status").notNull().default("NOT_SUBMITTED"),
    phone: text("phone"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "user_role_valid",
      sql`${table.role} in ('user', 'admin', 'operations')`,
    ),
    index("user_created_at_idx").on(table.createdAt),
    index("user_referred_by_idx").on(table.referredById),
  ],
);

export const sessions = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    mfaVerified: boolean("mfa_verified").notNull().default(false),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ipAddress: text("ipAddress"),
    userAgent: text("userAgent"),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const accounts = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("accountId").notNull(),
    providerId: text("providerId").notNull(),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("accessToken"),
    refreshToken: text("refreshToken"),
    idToken: text("idToken"),
    accessTokenExpiresAt: timestamp("accessTokenExpiresAt", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("account_provider_account_unique").on(
      table.providerId,
      table.accountId,
    ),
    index("account_user_id_idx").on(table.userId),
  ],
);

export const verifications = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const rateLimit = pgTable("rateLimit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("lastRequest", { mode: "number" }).notNull(),
});

export const twoFactor = pgTable(
  "twoFactor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backupCodes").notNull(),
    userId: text("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    verified: boolean("verified").notNull().default(false),
    failedVerificationCount: integer("failedVerificationCount").notNull().default(0),
    lockedUntil: timestamp("lockedUntil", { withTimezone: true }),
  },
  (table) => [uniqueIndex("two_factor_user_id_unique").on(table.userId)],
);

export const kycSubmissions = pgTable(
  "kyc_submissions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: submissionStatusEnum("status").notNull().default("REQUESTED"),
    submittedAt: timestamp("submitted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: text("reviewed_by").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewNote: text("review_note"),
  },
  (table) => [
    index("kyc_submissions_user_created_idx").on(
      table.userId,
      table.submittedAt,
    ),
    uniqueIndex("kyc_one_open_submission_per_user")
      .on(table.userId)
      .where(
        sql`${table.status} in ('REQUESTED'::kyc_submission_status, 'UNDER_REVIEW'::kyc_submission_status)`,
      ),
  ],
);

export const kycIdentityDetails = pgTable(
  "kyc_identity_details",
  {
    submissionId: text("submission_id").primaryKey()
      .references(() => kycSubmissions.id, { onDelete: "cascade" }),
    encryptedDetails: text("encrypted_details").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export const kycDocuments = pgTable(
  "kyc_documents",
  {
    id: text("id").primaryKey(),
    submissionId: text("submission_id")
      .notNull()
      .references(() => kycSubmissions.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull().unique(),
    category: text("category").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    encrypted: boolean("encrypted").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("kyc_document_size_positive", sql`${table.sizeBytes} > 0`),
    check("kyc_document_encrypted", sql`${table.encrypted} = true`),
    index("kyc_documents_submission_idx").on(table.submissionId),
  ],
);

export const depositRecords = pgTable(
  "deposit_records",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    amountBaseUnits: numeric("amount_base_units", {
      precision: 78,
      scale: 0,
    }).notNull(),
    assetCode: text("asset_code").notNull().default("USDT"),
    tokenDecimals: integer("token_decimals"),
    network: text("network"),
    tokenContract: text("token_contract"),
    transactionHash: text("transaction_hash").unique(),
    senderAddress: text("sender_address"),
    receiverAddress: text("receiver_address"),
    status: depositStatusEnum("status").notNull().default("PENDING"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "deposit_amount_positive",
      sql`${table.amountBaseUnits} > 0`,
    ),
    check(
      "deposit_confirmed_has_chain_evidence",
      sql`${table.status} <> 'CONFIRMED' OR (${table.transactionHash} IS NOT NULL AND ${table.network} IS NOT NULL AND ${table.tokenContract} IS NOT NULL AND ${table.tokenDecimals} BETWEEN 0 AND 36 AND ${table.senderAddress} IS NOT NULL AND ${table.receiverAddress} IS NOT NULL)`,
    ),
    index("deposit_user_created_idx").on(table.userId, table.createdAt),
    index("deposit_status_created_idx").on(table.status, table.createdAt),
  ],
);

export const withdrawalRecords = pgTable(
  "withdrawal_records",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    amountBaseUnits: numeric("amount_base_units", {
      precision: 78,
      scale: 0,
    }).notNull(),
    assetCode: text("asset_code").notNull().default("USDT"),
    tokenDecimals: integer("token_decimals"),
    network: text("network"),
    tokenContract: text("token_contract"),
    destinationAddress: text("destination_address"),
    transactionHash: text("transaction_hash").unique(),
    status: withdrawalStatusEnum("status").notNull().default("REQUESTED"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "withdrawal_amount_positive",
      sql`${table.amountBaseUnits} > 0`,
    ),
    check(
      "withdrawal_paid_has_chain_evidence",
      sql`${table.status} <> 'PAID' OR (${table.transactionHash} IS NOT NULL AND ${table.network} IS NOT NULL AND ${table.tokenContract} IS NOT NULL AND ${table.tokenDecimals} BETWEEN 0 AND 36 AND ${table.destinationAddress} IS NOT NULL)`,
    ),
    index("withdrawal_user_created_idx").on(table.userId, table.createdAt),
    index("withdrawal_status_created_idx").on(table.status, table.createdAt),
  ],
);

export const foundingApplications = pgTable(
  "founding_applications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("REQUESTED"),
    slot: integer("slot").unique(),
    investmentAccountId: text("investment_account_id")
      .unique()
      .references((): AnyPgColumn => investmentAccounts.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("founding_application_status_valid", sql`${table.status} in ('REQUESTED', 'WITHDRAWN', 'REJECTED', 'ALLOCATED')`),
    check("founding_allocation_slot_valid", sql`(${table.status} = 'ALLOCATED' AND ${table.slot} IS NOT NULL AND ${table.slot} BETWEEN 1 AND 100 AND ${table.investmentAccountId} IS NOT NULL) OR (${table.status} <> 'ALLOCATED' AND ${table.slot} IS NULL AND ${table.investmentAccountId} IS NULL)`),
    index("founding_application_status_created_idx").on(table.status, table.createdAt),
  ],
);

export const retopupRequests = pgTable(
  "retopup_requests",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    requestedBaseUnits: numeric("requested_base_units", { precision: 78, scale: 0 }).notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("retopup_request_amount_positive", sql`${table.requestedBaseUnits} > 0`),
    uniqueIndex("retopup_request_user_key_unique").on(table.userId, table.idempotencyKey),
    index("retopup_request_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const retopupRequestEvents = pgTable(
  "retopup_request_events",
  {
    id: text("id").primaryKey(),
    requestId: text("request_id").notNull().references(() => retopupRequests.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    actorUserId: text("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("retopup_event_type_valid", sql`${table.eventType} in ('REVIEW_STARTED', 'WITHDRAWN')`),
    uniqueIndex("retopup_event_once").on(table.requestId, table.eventType),
  ],
);

export const monthlyRoiClosings = pgTable("monthly_roi_closings", {
  id: text("id").primaryKey(),
  period: text("period").notNull().unique(),
  inputKind: text("input_kind").notNull(),
  valueScaled: numeric("value_scaled", { precision: 78, scale: 0 }).notNull(),
  reason: text("reason").notNull(),
  createdBy: text("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("monthly_roi_period_valid", sql`${table.period} ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'`),
  check("monthly_roi_kind_valid", sql`${table.inputKind} in ('PERCENT', 'USDT_AMOUNT')`),
  check("monthly_roi_reason_valid", sql`length(${table.reason}) between 10 and 500`),
]);

export const monthlyRoiEvents = pgTable("monthly_roi_events", {
  id: text("id").primaryKey(),
  closingId: text("closing_id").notNull().references(() => monthlyRoiClosings.id, { onDelete: "restrict" }),
  revision: integer("revision").notNull(),
  eventType: text("event_type").notNull(),
  inputKind: text("input_kind").notNull(),
  valueScaled: numeric("value_scaled", { precision: 78, scale: 0 }).notNull(),
  reason: text("reason").notNull(),
  actorUserId: text("actor_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("monthly_roi_event_type_valid", sql`${table.eventType} in ('REVISED', 'FINALIZED', 'CORRECTED')`),
  check("monthly_roi_event_kind_valid", sql`${table.inputKind} in ('PERCENT', 'USDT_AMOUNT')`),
  check("monthly_roi_event_reason_valid", sql`length(${table.reason}) between 10 and 500`),
  check("monthly_roi_event_revision_positive", sql`${table.revision} > 0`),
  uniqueIndex("monthly_roi_event_revision_unique").on(table.closingId, table.revision),
  uniqueIndex("monthly_roi_finalized_once").on(table.closingId).where(sql`${table.eventType} = 'FINALIZED'`),
]);

export const financialLedgerEntries = pgTable(
  "financial_ledger_entries",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    entryType: ledgerEntryTypeEnum("entry_type").notNull(),
    status: ledgerEntryStatusEnum("status").notNull().default("PENDING"),
    amountBaseUnits: numeric("amount_base_units", {
      precision: 78,
      scale: 0,
    }).notNull(),
    assetCode: text("asset_code").notNull(),
    tokenDecimals: integer("token_decimals").notNull(),
    network: text("network"),
    tokenContract: text("token_contract"),
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "ledger_amount_positive",
      sql`${table.amountBaseUnits} > 0`,
    ),
    check(
      "ledger_token_decimals_valid",
      sql`${table.tokenDecimals} between 0 and 36`,
    ),
    check(
      "ledger_verified_has_token_identity",
      sql`${table.status} <> 'VERIFIED' OR (${table.network} IS NOT NULL AND ${table.tokenContract} IS NOT NULL)`,
    ),
    index("ledger_user_created_idx").on(table.userId, table.createdAt),
    index("ledger_user_status_type_idx").on(
      table.userId,
      table.status,
      table.entryType,
    ),
  ],
);

export const ledgerAccounts = pgTable(
  "ledger_accounts",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull().unique(),
    label: text("label").notNull(),
    accountType: ledgerAccountTypeEnum("account_type").notNull(),
    ownerUserId: text("owner_user_id").references(() => users.id, {
      onDelete: "restrict",
    }),
    assetCode: text("asset_code").notNull(),
    tokenDecimals: integer("token_decimals").notNull(),
    network: text("network").notNull(),
    tokenContract: text("token_contract").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "ledger_account_decimals_valid",
      sql`${table.tokenDecimals} between 0 and 36`,
    ),
    index("ledger_accounts_owner_idx").on(table.ownerUserId, table.createdAt),
  ],
);

export const ledgerTransactions = pgTable(
  "ledger_transactions",
  {
    id: text("id").primaryKey(),
    eventType: ledgerTransactionTypeEnum("event_type").notNull(),
    status: ledgerTransactionStatusEnum("status").notNull().default("POSTED"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    sourceType: text("source_type"),
    sourceId: text("source_id"),
    reason: text("reason").notNull(),
    createdBy: text("created_by").notNull(),
    verifiedBy: text("verified_by").notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("ledger_transaction_reason_required", sql`length(${table.reason}) >= 10`),
    uniqueIndex("ledger_transaction_source_unique")
      .on(table.sourceType, table.sourceId)
      .where(sql`${table.sourceType} IS NOT NULL AND ${table.sourceId} IS NOT NULL`),
    index("ledger_transaction_created_idx").on(table.createdAt),
    index("ledger_transaction_event_idx").on(table.eventType, table.createdAt),
  ],
);

export const depositRequests = pgTable(
  "deposit_requests",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    amountBaseUnits: numeric("amount_base_units", {
      precision: 78,
      scale: 0,
    }).notNull(),
    simulationDecimals: integer("simulation_decimals").notNull().default(6),
    assetCode: text("asset_code").notNull().default("USDT"),
    status: depositRequestStatusEnum("status").notNull().default("REQUESTED"),
    simulationOnly: boolean("simulation_only").notNull().default(true),
    ledgerTransactionId: text("ledger_transaction_id")
      .unique()
      .references(() => ledgerTransactions.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("deposit_request_amount_positive", sql`${table.amountBaseUnits} > 0`),
    check("deposit_request_simulation_decimals", sql`${table.simulationDecimals} = 6`),
    check("deposit_request_simulation_only", sql`${table.simulationOnly} = true`),
    check(
      "deposit_request_ledger_only_when_verified",
      sql`${table.ledgerTransactionId} IS NULL OR ${table.status} = 'VERIFIED'`,
    ),
    index("deposit_requests_user_created_idx").on(table.userId, table.createdAt),
    index("deposit_requests_status_created_idx").on(table.status, table.createdAt),
  ],
);

export const simulatedDepositEvents = pgTable(
  "simulated_deposit_events",
  {
    id: text("id").primaryKey(),
    depositRequestId: text("deposit_request_id")
      .notNull()
      .references(() => depositRequests.id, { onDelete: "restrict" }),
    providerEventId: text("provider_event_id").notNull().unique(),
    transactionHash: text("transaction_hash").notNull().unique(),
    amountBaseUnits: numeric("amount_base_units", {
      precision: 78,
      scale: 0,
    }).notNull(),
    assetCode: text("asset_code").notNull(),
    tokenDecimals: integer("token_decimals").notNull(),
    network: text("network").notNull(),
    tokenContract: text("token_contract").notNull(),
    senderAddress: text("sender_address").notNull(),
    receiverAddress: text("receiver_address").notNull(),
    signature: text("signature").notNull(),
    signatureVerified: boolean("signature_verified").notNull(),
    result: simulatedDepositEventResultEnum("result").notNull(),
    resultReason: text("result_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("simulated_deposit_event_decimals", sql`${table.tokenDecimals} between 0 and 36`),
    index("simulated_deposit_events_request_idx").on(
      table.depositRequestId,
      table.createdAt,
    ),
    uniqueIndex("simulated_deposit_one_accepted_event")
      .on(table.depositRequestId)
      .where(sql`${table.result} = 'ACCEPTED'`),
  ],
);

export const depositRequestEvents = pgTable(
  "deposit_request_events",
  {
    id: text("id").primaryKey(),
    depositRequestId: text("deposit_request_id")
      .notNull()
      .references(() => depositRequests.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    fromStatus: depositRequestStatusEnum("from_status"),
    toStatus: depositRequestStatusEnum("to_status"),
    actorUserId: text("actor_user_id"),
    providerEventId: text("provider_event_id"),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("deposit_request_event_reason_required", sql`length(${table.reason}) >= 10`),
    index("deposit_request_events_history_idx").on(
      table.depositRequestId,
      table.createdAt,
    ),
  ],
);

export const ledgerPostings = pgTable(
  "ledger_postings",
  {
    id: text("id").primaryKey(),
    transactionId: text("transaction_id")
      .notNull()
      .references(() => ledgerTransactions.id, { onDelete: "restrict" }),
    accountId: text("account_id")
      .notNull()
      .references(() => ledgerAccounts.id, { onDelete: "restrict" }),
    direction: ledgerDirectionEnum("direction").notNull(),
    amountBaseUnits: numeric("amount_base_units", {
      precision: 78,
      scale: 0,
    }).notNull(),
    assetCode: text("asset_code").notNull(),
    tokenDecimals: integer("token_decimals").notNull(),
    network: text("network").notNull(),
    tokenContract: text("token_contract").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("ledger_posting_amount_positive", sql`${table.amountBaseUnits} > 0`),
    check(
      "ledger_posting_decimals_valid",
      sql`${table.tokenDecimals} between 0 and 36`,
    ),
    index("ledger_postings_transaction_idx").on(table.transactionId),
    index("ledger_postings_account_created_idx").on(
      table.accountId,
      table.createdAt,
    ),
  ],
);

export const investmentAccounts = pgTable(
  "investment_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    phase: investmentPhaseEnum("phase").notNull(),
    principalBaseUnits: numeric("principal_base_units", {
      precision: 78,
      scale: 0,
    }).notNull(),
    assetCode: text("asset_code").notNull(),
    tokenDecimals: integer("token_decimals").notNull(),
    network: text("network").notNull(),
    tokenContract: text("token_contract").notNull(),
    sourceTransactionId: text("source_transaction_id")
      .notNull()
      .unique()
      .references(() => ledgerTransactions.id, { onDelete: "restrict" }),
    status: investmentAccountStatusEnum("status")
      .notNull()
      .default("PENDING_RULES"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "investment_principal_positive",
      sql`${table.principalBaseUnits} > 0`,
    ),
    check(
      "investment_token_decimals_valid",
      sql`${table.tokenDecimals} between 0 and 36`,
    ),
    index("investment_accounts_user_created_idx").on(
      table.userId,
      table.createdAt,
    ),
    index("investment_accounts_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
  ],
);

export const investmentAccountEvents = pgTable(
  "investment_account_events",
  {
    id: text("id").primaryKey(),
    investmentAccountId: text("investment_account_id")
      .notNull()
      .references(() => investmentAccounts.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    status: investmentAccountStatusEnum("status").notNull(),
    actorUserId: text("actor_user_id").notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("investment_event_reason_required", sql`length(${table.reason}) >= 10`),
    index("investment_account_events_history_idx").on(
      table.investmentAccountId,
      table.createdAt,
    ),
  ],
);

export const foundingAllocationContributions = pgTable(
  "founding_allocation_contributions",
  {
    id: text("id").primaryKey(),
    applicationId: text("application_id").notNull()
      .references(() => foundingApplications.id, { onDelete: "restrict" }),
    investmentAccountId: text("investment_account_id").notNull().unique()
      .references(() => investmentAccounts.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("founding_allocation_contributions_application_idx").on(table.applicationId),
  ],
);

export const binaryPlacements = pgTable(
  "binary_placements",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "restrict" }),
    sponsorUserId: text("sponsor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    parentUserId: text("parent_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    leg: binaryLegEnum("leg").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("binary_placement_not_self", sql`${table.userId} <> ${table.parentUserId}`),
    check("binary_sponsor_not_self", sql`${table.userId} <> ${table.sponsorUserId}`),
    uniqueIndex("binary_placement_parent_leg_unique").on(
      table.parentUserId,
      table.leg,
    ),
    index("binary_placement_sponsor_idx").on(table.sponsorUserId),
  ],
);

export const businessRules = pgTable(
  "business_rules",
  {
    id: text("id").primaryKey(),
    label: text("label").notNull(),
    value: text("value").notNull(),
    status: ruleStatusEnum("status").notNull(),
    version: integer("version").notNull().default(1),
    note: text("note"),
    sortOrder: integer("sort_order").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("business_rules_sort_order_idx").on(table.sortOrder)],
);

export const businessRuleVersions = pgTable(
  "business_rule_versions",
  {
    id: text("id").primaryKey(),
    ruleId: text("rule_id")
      .notNull()
      .references(() => businessRules.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    label: text("label").notNull(),
    value: text("value").notNull(),
    status: ruleStatusEnum("status").notNull(),
    note: text("note"),
    reason: text("reason").notNull(),
    proposedBy: text("proposed_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("business_rule_version_positive", sql`${table.version} > 0`),
    check("business_rule_version_reason_required", sql`length(${table.reason}) >= 10`),
    uniqueIndex("business_rule_version_number_unique").on(
      table.ruleId,
      table.version,
    ),
    index("business_rule_versions_rule_created_idx").on(
      table.ruleId,
      table.createdAt,
    ),
  ],
);

export const businessRuleDecisions = pgTable(
  "business_rule_decisions",
  {
    id: text("id").primaryKey(),
    versionId: text("version_id")
      .notNull()
      .unique()
      .references(() => businessRuleVersions.id, { onDelete: "restrict" }),
    decision: businessRuleDecisionEnum("decision").notNull(),
    approverUserId: text("approver_user_id").notNull(),
    reason: text("reason").notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("business_rule_decision_reason_required", sql`length(${table.reason}) >= 10`),
    index("business_rule_decisions_approver_idx").on(
      table.approverUserId,
      table.decidedAt,
    ),
  ],
);

export const binaryTreeSettings = pgTable(
  "binary_tree_settings",
  {
    id: text("id").primaryKey(),
    placementEnabled: boolean("placement_enabled").notNull().default(false),
    volumeCalculationsEnabled: boolean("volume_calculations_enabled")
      .notNull()
      .default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("binary_tree_singleton", sql`${table.id} = 'default'`),
    check(
      "binary_volume_requires_placement",
      sql`NOT ${table.volumeCalculationsEnabled} OR ${table.placementEnabled}`,
    ),
  ],
);

export const serviceRequests = pgTable(
  "service_requests",
  {
    id: text("id").primaryKey(),
    reference: text("reference").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    moduleKey: text("module_key").notNull().default("travel"),
    serviceType: text("service_type").notNull(),
    subject: text("subject").notNull(),
    tripDetails: jsonb("trip_details").$type<{
      tripType?: "ONE_WAY" | "ROUND_TRIP" | "MULTI_CITY";
      passengers?: number;
      cabinClass?: "ECONOMY" | "PREMIUM_ECONOMY" | "BUSINESS" | "FIRST";
      legs?: Array<{
        origin: string;
        destination: string;
        date: string;
      }>;
    }>(),
    clientSummary: text("client_summary"),
    status: serviceRequestStatusEnum("status")
      .notNull()
      .default("SUBMITTED"),
    assignedToId: text("assigned_to_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "service_request_module_travel_only",
      sql`${table.moduleKey} = 'travel'`,
    ),
    check(
      "service_request_type_valid",
      sql`${table.serviceType} in ('FLIGHT_SEARCH', 'CORPORATE_TRAVEL', 'GROUP_TRAVEL', 'ITINERARY_ASSISTANCE', 'BOOKING_MODIFICATION', 'CANCELLATION', 'BUSINESS_OPERATIONS')`,
    ),
    check("service_request_subject_length", sql`length(${table.subject}) between 3 and 160`),
    check(
      "service_request_client_summary_length",
      sql`${table.clientSummary} IS NULL OR length(${table.clientSummary}) <= 4000`,
    ),
    check(
      "service_request_assignee_role",
      sql`${table.assignedToId} IS NULL OR ${table.assignedToId} <> ${table.userId}`,
    ),
    index("service_requests_user_created_idx").on(
      table.userId,
      table.createdAt,
    ),
    index("service_requests_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
    index("service_requests_assignee_status_idx").on(
      table.assignedToId,
      table.status,
    ),
  ],
);

export const serviceRequestEvents = pgTable(
  "service_request_events",
  {
    id: text("id").primaryKey(),
    serviceRequestId: text("service_request_id")
      .notNull()
      .references(() => serviceRequests.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    visibility: serviceRequestVisibilityEnum("visibility")
      .notNull()
      .default("CLIENT"),
    actorUserId: text("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    fromStatus: serviceRequestStatusEnum("from_status"),
    toStatus: serviceRequestStatusEnum("to_status"),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "service_request_event_type_valid",
      sql`${table.eventType} in ('REQUEST_SUBMITTED', 'CLIENT_MESSAGE', 'STATUS_UPDATED', 'ASSIGNED', 'INTERNAL_NOTE', 'OUTCOME_RECORDED')`,
    ),
    check(
      "service_request_event_message_length",
      sql`length(${table.message}) between 1 and 4000`,
    ),
    check(
      "service_request_event_status_pair",
      sql`(${table.fromStatus} IS NULL AND ${table.toStatus} IS NULL) OR (${table.fromStatus} IS NOT NULL AND ${table.toStatus} IS NOT NULL)`,
    ),
    index("service_request_events_history_idx").on(
      table.serviceRequestId,
      table.createdAt,
    ),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id"),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    metadata: jsonb("metadata").$type<Record<string, string | number | boolean>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("audit_logs_actor_created_idx").on(
      table.actorUserId,
      table.createdAt,
    ),
    index("audit_logs_target_idx").on(table.targetType, table.targetId),
  ],
);

export const schema = {
  user: users,
  session: sessions,
  account: accounts,
  verification: verifications,
  rateLimit,
  twoFactor,
  kycSubmissions,
  kycIdentityDetails,
  kycDocuments,
  depositRecords,
  withdrawalRecords,
  foundingApplications,
  retopupRequests,
  retopupRequestEvents,
  monthlyRoiClosings,
  monthlyRoiEvents,
  financialLedgerEntries,
  ledgerAccounts,
  ledgerTransactions,
  depositRequests,
  simulatedDepositEvents,
  depositRequestEvents,
  ledgerPostings,
  investmentAccounts,
  investmentAccountEvents,
  foundingAllocationContributions,
  binaryPlacements,
  binaryTreeSettings,
  businessRules,
  businessRuleVersions,
  businessRuleDecisions,
  serviceRequests,
  serviceRequestEvents,
  auditLogs,
};
