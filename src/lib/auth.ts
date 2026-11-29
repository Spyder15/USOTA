import "server-only";
import { drizzleAdapter, type DB } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { getDb } from "@/db";
import { schema } from "@/db/schema";
import { z } from "zod";
import { encryptPii, getPiiEncryptionKey } from "@/lib/pii";

type AuthOptions = {
  database: DB;
  secret: string;
  baseURL: string;
};

export function createAuth({ database, secret, baseURL }: AuthOptions) {
  if (secret.length < 32) {
    throw new Error("AUTH_SECRET must contain at least 32 characters.");
  }

  const trustedOrigin = new URL(baseURL).origin;
  if (process.env.NODE_ENV === "production" && !trustedOrigin.startsWith("https://")) {
    throw new Error("BETTER_AUTH_URL must use HTTPS in production.");
  }

  return betterAuth({
    appName: "USOTA",
    baseURL,
    secret,
    trustedOrigins: [trustedOrigin],
    database: drizzleAdapter(database, {
      provider: "pg",
      schema,
      transaction: true,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    user: {
      additionalFields: {
        role: {
          type: ["user", "admin"],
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
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const phone = validatePhone("phone" in user ? user.phone : undefined);
            if (!phone.success) {
              throw new APIError("BAD_REQUEST", {
                message: "A valid international phone number is required.",
              });
            }
            return {
              data: {
                ...user,
                phone: encryptPii(phone.data, getPiiEncryptionKey()),
              },
            };
          },
        },
        update: {
          before: async (user) => {
            if (!("phone" in user)) {
              return;
            }
            const phone = validatePhone(user.phone);
            if (!phone.success) {
              throw new APIError("BAD_REQUEST", {
                message: "A valid international phone number is required.",
              });
            }
            return { data: { ...user, phone: encryptPii(phone.data, getPiiEncryptionKey()) } };
          },
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 12,
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 10,
      storage: "database",
    },
    advanced: {
      useSecureCookies: process.env.NODE_ENV === "production",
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

  authInstance = createAuth({
    database: getDb(),
    secret,
    baseURL,
  });
  return authInstance;
}
