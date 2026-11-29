import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import { and, eq } from "drizzle-orm";
import { getDb } from "../src/db";
import { auditLogs, users } from "../src/db/schema";
import { getAuth } from "../src/lib/auth";

loadEnvConfig(process.cwd());

const syntheticAdmin = {
  email: "admin@usota.test",
  name: "Synthetic USOTA Admin",
  phone: "+15555550101",
} as const;

function assertDevelopmentBootstrapEnabled() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Development admin bootstrap is forbidden in production.");
  }
  if (process.env.USOTA_DEV_ADMIN_BOOTSTRAP_ENABLED !== "true") {
    throw new Error(
      "Set USOTA_DEV_ADMIN_BOOTSTRAP_ENABLED=true explicitly for local admin bootstrap.",
    );
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required for local admin bootstrap.");
  }
  let hostname: string;
  try {
    hostname = new URL(connectionString).hostname;
  } catch {
    throw new Error("DATABASE_URL must be a valid local PostgreSQL URL.");
  }
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname)) {
    throw new Error("Development admin bootstrap is restricted to a local PostgreSQL host.");
  }
}

async function bootstrapAdmin() {
  assertDevelopmentBootstrapEnabled();

  const password = process.env.DEV_ADMIN_PASSWORD;
  if (!password || password.length < 12 || password.length > 128) {
    throw new Error(
      "DEV_ADMIN_PASSWORD must be set to 12–128 characters for local admin bootstrap.",
    );
  }

  const db = getDb();
  const existing = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.email, syntheticAdmin.email))
    .limit(1);

  if (existing[0]?.role === "admin") {
    console.info("Synthetic local admin is already bootstrapped.");
    return;
  }
  if (existing[0]) {
    throw new Error(
      "The reserved synthetic admin email already belongs to a standard user; refusing implicit promotion.",
    );
  }

  const result = await getAuth().api.signUpEmail({
    body: {
      email: syntheticAdmin.email,
      name: syntheticAdmin.name,
      password,
      phone: syntheticAdmin.phone,
    },
  });

  await db.transaction(async (tx) => {
    const promoted = await tx
      .update(users)
      .set({ role: "admin", updatedAt: new Date() })
      .where(and(eq(users.id, result.user.id), eq(users.role, "user")))
      .returning({ id: users.id });
    if (!promoted[0]) {
      throw new Error("The synthetic account could not be promoted.");
    }

    await tx.insert(auditLogs).values({
      id: randomUUID(),
      action: "DEVELOPMENT_ADMIN_BOOTSTRAPPED",
      targetType: "user",
      targetId: result.user.id,
      metadata: { environment: "development", synthetic: true },
    });
  });

  console.info("Bootstrapped the synthetic local admin account.");
}

bootstrapAdmin().catch((error: unknown) => {
  const message =
    error instanceof Error &&
    /^(Development admin bootstrap|Set USOTA_DEV_ADMIN_BOOTSTRAP_ENABLED|DEV_ADMIN_PASSWORD|DATABASE_URL|The reserved synthetic admin email|AUTH_SECRET|BETTER_AUTH_URL|PII_ENCRYPTION_KEY)/.test(
      error.message,
    )
      ? error.message
      : "Unexpected failure; details were suppressed to avoid logging credentials.";
  console.error("Local admin bootstrap failed:", message);
  process.exitCode = 1;
});
