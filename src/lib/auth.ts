import "server-only";
import { randomUUID } from "node:crypto";
import { drizzleAdapter, type DB } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { twoFactor } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import { getDb } from "@/db";
import { schema, users } from "@/db/schema";
import { schema as mysqlAuthSchema, users as mysqlUsers } from "@/db/mysql-auth/schema";
import { getExperimentalMysqlAuthDb, isExperimentalMysqlIdentityEnabled } from "@/db/mysql-auth";
import { z } from "zod";
import { encryptPii, getPiiEncryptionKey } from "@/lib/pii";
import { isFinancialPortalEnabled } from "@/lib/financial-portal";

type AuthOptions = {
  database: DB;
  secret: string;
  baseURL: string;
  experimentalMysql?: boolean;
};

export function createAuth({ database, secret, baseURL, experimentalMysql = false }: AuthOptions) {
  if (secret.length < 32) {
    throw new Error("AUTH_SECRET must contain at least 32 characters.");
  }
  if (experimentalMysql && process.env.NODE_ENV === "production") {
    throw new Error("Experimental MySQL authentication is unavailable in production.");
  }

  const trustedOrigin = new URL(baseURL).origin;
  const isEndToEndTest =
    process.env.NODE_ENV !== "production" &&
    process.env.USOTA_E2E_TEST === "true";
  if (process.env.NODE_ENV === "production" && !trustedOrigin.startsWith("https://")) {
    throw new Error("BETTER_AUTH_URL must use HTTPS in production.");
  }

  return betterAuth({
    appName: "First Flight Fare",
    baseURL,
    secret,
    trustedOrigins: [trustedOrigin],
    database: drizzleAdapter(database, {
      provider: experimentalMysql ? "mysql" : "pg",
      schema: experimentalMysql ? mysqlAuthSchema : schema,
      transaction: true,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        if (context.path === "/sign-out") return;
        const referral = context.path === "/sign-up/email" && isFinancialPortalEnabled()
          ? context.request?.headers.get("x-usota-referral-code")
          : null;
        if (referral) {
          if (!/^[A-Z0-9]{20}$/.test(referral)) {
            throw new APIError("BAD_REQUEST", { message: "Invalid referral code." });
          }
          const sponsors = experimentalMysql
            ? await (database as MySql2Database<typeof mysqlAuthSchema>)
                .select({ id: mysqlUsers.id })
                .from(mysqlUsers)
                .where(eq(mysqlUsers.referralCode, referral))
                .limit(1)
            : await (database as ReturnType<typeof getDb>)
                .select({ id: users.id })
                .from(users)
                .where(eq(users.referralCode, referral))
                .limit(1);
          if (!sponsors[0]) {
            throw new APIError("BAD_REQUEST", { message: "Invalid referral code." });
          }
          (context.context as typeof context.context & { usotaSponsorId?: string })
            .usotaSponsorId = sponsors[0].id;
        }
        const session = await getSessionFromCtx(context, { disableRefresh: true });
        if (session?.user.accountStatus === "SUSPENDED") {
          throw new APIError("FORBIDDEN", {
            code: "ACCOUNT_SUSPENDED",
            message: "Unable to sign in.",
          });
        }
      }),
    },
    user: {
      additionalFields: {
        role: {
          type: ["user", "admin", "operations"],
          required: false,
          defaultValue: "user",
          input: false,
        },
        accountStatus: {
          type: ["ACTIVE", "SUSPENDED"],
          required: false,
          defaultValue: "ACTIVE",
          input: false,
        },
        kycStatus: {
          type: [
            "NOT_SUBMITTED",
            "REQUESTED",
            "UNDER_REVIEW",
            "APPROVED",
            "REJECTED",
          ],
          required: false,
          defaultValue: "NOT_SUBMITTED",
          input: false,
        },
        phone: {
          type: "string",
          required: true,
          input: true,
          returned: false,
        },
        referralCode: {
          type: "string",
          required: false,
          input: false,
        },
        referredById: {
          type: "string",
          required: false,
          input: false,
          returned: false,
        },
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session, context) => {
            const user = await context?.context.internalAdapter.findUserById(session.userId);
            if (!user || !("accountStatus" in user) || user.accountStatus !== "ACTIVE") {
              throw new APIError("FORBIDDEN", { message: "Unable to sign in." });
            }
          },
        },
      },
      user: {
        create: {
          before: async (user, context) => {
            const phone = validatePhone("phone" in user ? user.phone : undefined);
            if (!phone.success) {
              throw new APIError("BAD_REQUEST", {
                message: "A valid international phone number is required.",
              });
            }
            const referredById = (context?.context as
              | { usotaSponsorId?: string }
              | undefined)?.usotaSponsorId ?? null;
            return {
              data: {
                ...user,
                referralCode: randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase(),
                referredById,
                phone: encryptPii(phone.data, getPiiEncryptionKey()),
              },
            };
          },
        },
        update: {
          before: async (user) => {
            if (!("phone" in user) && !("referralCode" in user)) {
              return;
            }
            const data = { ...user };
            if ("phone" in user) {
              const phone = validatePhone(user.phone);
              if (!phone.success) {
                throw new APIError("BAD_REQUEST", {
                  message: "A valid international phone number is required.",
                });
              }
              data.phone = encryptPii(phone.data, getPiiEncryptionKey());
            }
            if ("referralCode" in user) {
              if (!user.id) {
                throw new APIError("BAD_REQUEST", {
                  message: "The referral code cannot be changed.",
                });
              }
              const existing = experimentalMysql
                ? await (database as MySql2Database<typeof mysqlAuthSchema>)
                    .select({ referralCode: mysqlUsers.referralCode })
                    .from(mysqlUsers)
                    .where(eq(mysqlUsers.id, user.id))
                    .limit(1)
                : await getDb()
                    .select({ referralCode: users.referralCode })
                    .from(users)
                    .where(eq(users.id, user.id))
                    .limit(1);
              data.referralCode = existing[0]?.referralCode;
            }
            return { data };
          },
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 12,
      additionalFields: {
        mfaVerified: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    plugins: [twoFactor({ issuer: "First Flight Fare" })],
    rateLimit: {
      enabled: true,
      window: 60,
      max: isEndToEndTest ? 1000 : 10,
      storage: isEndToEndTest ? "memory" : "database",
      ...(isEndToEndTest
        ? {
            customRules: {
              "/sign-in/email": { window: 60, max: 1000 },
              "/sign-up/email": { window: 60, max: 1000 },
              "/two-factor/*": { window: 60, max: 1000 },
            },
          }
        : {}),
    },
    advanced: {
      useSecureCookies: process.env.NODE_ENV === "production",
      ipAddress: { ipAddressHeaders: [] },
    },
  });
}

function validatePhone(value: unknown) {
  return z
    .string()
    .trim()
    .transform((phone) => phone.replace(/[\s().-]/g, ""))
    .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/))
    .safeParse(value);
}

let authInstance: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
  if (authInstance) {
    return authInstance;
  }

  const secret = process.env.AUTH_SECRET;
  const baseURL = process.env.BETTER_AUTH_URL;
  if (!secret) {
    throw new Error("AUTH_SECRET must be configured before authentication.");
  }
  if (!baseURL) {
    throw new Error("BETTER_AUTH_URL must be configured before authentication.");
  }

  const experimentalMysql = isExperimentalMysqlIdentityEnabled();
  authInstance = createAuth({
    database: experimentalMysql ? getExperimentalMysqlAuthDb() : getDb(),
    secret,
    baseURL,
    experimentalMysql,
  });
  return authInstance;
}
