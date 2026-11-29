import { loadEnvConfig } from "@next/env";
import { eq } from "drizzle-orm";
import { getDb } from "../src/db";
import { getAuth } from "../src/lib/auth";
import { seedBusinessRules } from "../src/lib/business-rules";
import {
  businessRuleVersions,
  businessRules,
  users,
} from "../src/db/schema";

loadEnvConfig(process.cwd());

function assertDevelopmentSeedEnabled() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Synthetic database seeding is forbidden in production.");
  }
  if (process.env.USOTA_DEV_SEED_ENABLED !== "true") {
    throw new Error(
      "Set USOTA_DEV_SEED_ENABLED=true explicitly to seed synthetic local data.",
    );
  }
  assertLocalDatabaseUrl();
}

function assertLocalDatabaseUrl() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required for local synthetic seeding.");
  }
  let hostname: string;
  try {
    hostname = new URL(connectionString).hostname;
  } catch {
    throw new Error("DATABASE_URL must be a valid local PostgreSQL URL.");
  }
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname)) {
    throw new Error("Synthetic seeding is restricted to a local PostgreSQL host.");
  }
}

async function seedSyntheticMember() {
  const password = process.env.SEED_MEMBER_PASSWORD;
  if (!password || password.length < 12 || password.length > 128) {
    throw new Error(
      "SEED_MEMBER_PASSWORD must be set to 12–128 characters for local seeding.",
    );
  }

  const email = "member@usota.test";
  const db = getDb();
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing[0]) {
    return;
  }

  await getAuth().api.signUpEmail({
    body: {
      email,
      name: "Synthetic USOTA Member",
      password,
      phone: "+15555550102",
    },
  });
}

async function main() {
  assertDevelopmentSeedEnabled();
  await seedSyntheticMember();

  const db = getDb();
  await db.transaction(async (tx) => {
    for (const rule of seedBusinessRules) {
      await tx
        .insert(businessRules)
        .values({
          ...rule,
        })
        .onConflictDoUpdate({
          target: businessRules.id,
          set: {
            label: rule.label,
            value: rule.value,
            status: rule.status,
            note: rule.note ?? null,
            sortOrder: rule.sortOrder,
            updatedAt: new Date(),
          },
        });

      const versions = await tx
        .select({ id: businessRuleVersions.id })
        .from(businessRuleVersions)
        .where(eq(businessRuleVersions.ruleId, rule.id))
        .limit(1);
      if (!versions[0]) {
        await tx.insert(businessRuleVersions).values({
          id: `baseline-${rule.id}`,
          ruleId: rule.id,
          version: 1,
          label: rule.label,
          value: rule.value,
          status: rule.status,
          note: rule.note ?? null,
          reason: "Synthetic development seed baseline; not an owner approval.",
          proposedBy: "system",
        });
      }
    }
  });

  console.info("Seeded one synthetic member and the business-rule register.");
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error &&
    /^(Synthetic database|Set USOTA_DEV_SEED_ENABLED|SEED_MEMBER_PASSWORD|DATABASE_URL|Synthetic seeding|AUTH_SECRET|BETTER_AUTH_URL|PII_ENCRYPTION_KEY)/.test(
      error.message,
    )
      ? error.message
      : "Unexpected failure; details were suppressed to avoid logging credentials.";
  console.error("Local seed failed:", message);
  process.exitCode = 1;
});
