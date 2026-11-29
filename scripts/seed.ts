import { loadEnvConfig } from "@next/env";
import { eq } from "drizzle-orm";
import { getDb } from "../src/db";
import { getAuth } from "../src/lib/auth";
import { seedBusinessRules } from "../src/lib/business-rules";
import { businessRules, users } from "../src/db/schema";

loadEnvConfig(process.cwd());

async function seedUser(
  email: string,
  name: string,
  password: string | undefined,
  role: "user" | "admin",
) {
  if (!password || password.length < 12) {
    throw new Error(
      `${role === "admin" ? "SEED_ADMIN_PASSWORD" : "SEED_MEMBER_PASSWORD"} must be set to at least 12 characters.`,
    );
  }

  const db = getDb();
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  let userId = existing[0]?.id;

  if (!userId) {
    const result = await getAuth().api.signUpEmail({
      body: {
        email,
        name,
        password,
        phone: role === "admin" ? "+15555550101" : "+15555550102",
      },
    });
    userId = result.user.id;
  }

  await db.update(users).set({ role }).where(eq(users.id, userId));
}

async function main() {
  await seedUser(
    "admin@usota.test",
    "Synthetic USOTA Admin",
    process.env.SEED_ADMIN_PASSWORD,
    "admin",
  );
  await seedUser(
    "member@usota.test",
    "Synthetic USOTA Member",
    process.env.SEED_MEMBER_PASSWORD,
    "user",
  );

  const db = getDb();
  for (const rule of seedBusinessRules) {
    await db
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
  }

  console.info("Seeded 2 synthetic accounts and the business-rule register.");
}

main().catch((error: unknown) => {
  console.error("Local seed failed:", error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
});
