import { bigint, boolean, datetime, index, int, mysqlTable, text, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";

const id = (name: string) => varchar(name, { length: 128 });
const time = (name: string) => datetime(name, { fsp: 6, mode: "date" });

export const users = mysqlTable("user", {
  id: id("id").primaryKey(),
  name: text("name").notNull(),
  email: varchar("email", { length: 255 }).notNull(),
  emailVerified: boolean("emailVerified").notNull().default(false),
  twoFactorEnabled: boolean("twoFactorEnabled").notNull().default(false),
  image: text("image"),
  role: varchar("role", { length: 16 }).notNull().default("user"),
  referralCode: varchar("referral_code", { length: 128 }).notNull(),
  referredById: id("referred_by_id"),
  accountStatus: varchar("account_status", { length: 16 }).notNull().default("ACTIVE"),
  kycStatus: varchar("kyc_status", { length: 32 }).notNull().default("NOT_SUBMITTED"),
  phone: text("phone"),
  createdAt: time("createdAt").notNull().default(sql`CURRENT_TIMESTAMP(6)`),
  updatedAt: time("updatedAt").notNull().default(sql`CURRENT_TIMESTAMP(6)`),
}, (table) => [
  uniqueIndex("user_email_unique").on(table.email),
  uniqueIndex("user_referral_code_unique").on(table.referralCode),
  index("user_created_at_idx").on(table.createdAt),
  index("user_referred_by_idx").on(table.referredById),
]);

export const sessions = mysqlTable("session", {
  id: id("id").primaryKey(),
  expiresAt: time("expiresAt").notNull(),
  token: varchar("token", { length: 255 }).notNull(),
  mfaVerified: boolean("mfa_verified").notNull().default(false),
  createdAt: time("createdAt").notNull().default(sql`CURRENT_TIMESTAMP(6)`),
  updatedAt: time("updatedAt").notNull().default(sql`CURRENT_TIMESTAMP(6)`),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: id("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
}, (table) => [uniqueIndex("session_token_unique").on(table.token), index("session_user_id_idx").on(table.userId)]);

export const accounts = mysqlTable("account", {
  id: id("id").primaryKey(),
  accountId: id("accountId").notNull(),
  providerId: id("providerId").notNull(),
  userId: id("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: time("accessTokenExpiresAt"),
  refreshTokenExpiresAt: time("refreshTokenExpiresAt"),
  scope: text("scope"),
  password: text("password"),
  createdAt: time("createdAt").notNull().default(sql`CURRENT_TIMESTAMP(6)`),
  updatedAt: time("updatedAt").notNull().default(sql`CURRENT_TIMESTAMP(6)`),
}, (table) => [uniqueIndex("account_provider_account_unique").on(table.providerId, table.accountId), index("account_user_id_idx").on(table.userId)]);

export const verifications = mysqlTable("verification", {
  id: id("id").primaryKey(),
  identifier: varchar("identifier", { length: 255 }).notNull(),
  value: text("value").notNull(),
  expiresAt: time("expiresAt").notNull(),
  createdAt: time("createdAt").default(sql`CURRENT_TIMESTAMP(6)`),
  updatedAt: time("updatedAt").default(sql`CURRENT_TIMESTAMP(6)`),
}, (table) => [index("verification_identifier_idx").on(table.identifier)]);

export const rateLimit = mysqlTable("rateLimit", {
  id: id("id").primaryKey(),
  key: varchar("key", { length: 255 }).notNull(),
  count: int("count").notNull(),
  lastRequest: bigint("lastRequest", { mode: "number" }).notNull(),
}, (table) => [uniqueIndex("rateLimit_key_unique").on(table.key)]);

export const twoFactor = mysqlTable("twoFactor", {
  id: id("id").primaryKey(),
  secret: text("secret").notNull(),
  backupCodes: text("backupCodes").notNull(),
  userId: id("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  verified: boolean("verified").notNull().default(false),
  failedVerificationCount: int("failedVerificationCount").notNull().default(0),
  lockedUntil: time("lockedUntil"),
}, (table) => [uniqueIndex("two_factor_user_id_unique").on(table.userId)]);

export const schema = { user: users, session: sessions, account: accounts, verification: verifications, rateLimit, twoFactor };
