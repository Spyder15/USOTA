import { randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import type { Pool, ResultSetHeader } from "mysql2/promise";

type Execute = (query: SQL) => Promise<{ rows: unknown[] }>;
type Category = "client" | "operations" | "mfa";

export async function consumeActionLimit(
  execute: Execute,
  userId: string,
  category: Category,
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

export async function consumeMysqlActionLimit(
  pool: Pool,
  userId: string,
  category: Category,
  now = Date.now(),
) {
  const max = category === "client" ? 30 : category === "mfa" ? 5 : 60;
  const cutoff = now - 60_000;
  const [result] = await pool.execute<ResultSetHeader>(
    `INSERT INTO \`rateLimit\` (\`id\`, \`key\`, \`count\`, \`lastRequest\`)
     VALUES (?, ?, LAST_INSERT_ID(1), ?)
     ON DUPLICATE KEY UPDATE
       \`count\` = LAST_INSERT_ID(CASE WHEN \`lastRequest\` <= ? THEN 1 ELSE \`count\` + 1 END),
       \`lastRequest\` = CASE WHEN \`lastRequest\` <= ? THEN ? ELSE \`lastRequest\` END`,
    [randomUUID(), `action:${category}:${userId}`, now, cutoff, cutoff, now],
  );
  const count = result.insertId;
  if (!Number.isSafeInteger(count) || count < 1) {
    throw new Error("Action rate limit unavailable.");
  }
  return count <= max;
}
