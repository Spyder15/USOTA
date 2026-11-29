import {
  boolean,
  bigint,
  check,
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

export const users = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("emailVerified").notNull().default(false),
    image: text("image"),
    role: text("role").notNull().default("user"),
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
    check("user_role_valid", sql`${table.role} in ('user', 'admin')`),
    index("user_created_at_idx").on(table.createdAt),
  ],
);

export const sessions = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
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

export const businessRules = pgTable(
  "business_rules",
  {
    id: text("id").primaryKey(),
    label: text("label").notNull(),
    value: text("value").notNull(),
    status: ruleStatusEnum("status").notNull(),
    note: text("note"),
    sortOrder: integer("sort_order").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("business_rules_sort_order_idx").on(table.sortOrder)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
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
  kycSubmissions,
  kycDocuments,
  depositRecords,
  withdrawalRecords,
  financialLedgerEntries,
  businessRules,
  auditLogs,
};
