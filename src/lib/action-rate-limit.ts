import { randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";

type Execute = (query: SQL) => Promise<{ rows: unknown[] }>;

export async function consumeActionLimit(
  execute: Execute,
  userId: string,
  category: "client" | "operations" | "mfa",
  now = Date.now(),
) {
  const max = category === "client" ? 30 : category === "mfa" ? 5 : 60;
  const windowMs = 60_000;
  const key = `action:${category}:${userId}`;
  const result = await execute(sql`
    INSERT INTO "rateLimit" ("id", "key", "count", "lastRequest")
    VALUES (${randomUUID()}, ${key}, 1, ${now})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "rateLimit"."lastRequest" <= ${now - windowMs} THEN 1
        ELSE "rateLimit"."count" + 1
      END,
      "lastRequest" = CASE
        WHEN "rateLimit"."lastRequest" <= ${now - windowMs} THEN ${now}
        ELSE "rateLimit"."lastRequest"
      END
    RETURNING "count"
  `);
  const count = (result.rows[0] as { count?: unknown } | undefined)?.count;
  if (typeof count !== "number") throw new Error("Action rate limit unavailable.");
  return count <= max;
}
