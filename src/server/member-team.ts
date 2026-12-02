import "server-only";
import { sql } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { cursorPageResult, PAGE_SIZE, parseCursor, type CursorDirection } from "@/lib/pagination";

type TeamMember = {
  id: string;
  name: string;
  parentName: string;
  leg: "LEFT" | "RIGHT";
  rootLeg: "LEFT" | "RIGHT";
  depth: number;
  createdAt: Date | string;
};

export async function getMemberBinaryTeam(
  userId: string,
  db: AppDatabase = getDb(),
  cursorValue?: unknown,
  direction: CursorDirection = "next",
) {
  const cursor = parseCursor(cursorValue);
  const result = await db.execute<TeamMember>(sql`
    WITH RECURSIVE team AS (
      SELECT p.user_id, p.parent_user_id, p.leg, p.leg AS root_leg,
             1 AS depth, ARRAY[${userId}::text, p.user_id] AS path, p.created_at
      FROM binary_placements p
      WHERE p.parent_user_id = ${userId}
      UNION ALL
      SELECT p.user_id, p.parent_user_id, p.leg, t.root_leg,
             t.depth + 1, t.path || p.user_id, p.created_at
      FROM binary_placements p
      JOIN team t ON p.parent_user_id = t.user_id
      WHERE t.depth < 50 AND NOT (p.user_id = ANY(t.path))
    )
    SELECT t.user_id AS id, member.name, parent.name AS "parentName",
           t.leg, t.root_leg AS "rootLeg", t.depth, t.created_at AS "createdAt"
    FROM team t
    JOIN "user" member ON member.id = t.user_id
    JOIN "user" parent ON parent.id = t.parent_user_id
    WHERE ${cursor ? direction === "next"
      ? sql`(t.created_at, t.user_id) < (${cursor.createdAt}, ${cursor.id})`
      : sql`(t.created_at, t.user_id) > (${cursor.createdAt}, ${cursor.id})`
      : sql`true`}
    ORDER BY t.created_at ${direction === "previous" ? sql`ASC` : sql`DESC`},
             t.user_id ${direction === "previous" ? sql`ASC` : sql`DESC`}
    LIMIT ${PAGE_SIZE + 1}
  `);
  const rows = result.rows.map((row) => ({
    ...row,
    createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt),
  }));
  const resultPage = cursorPageResult(rows, direction, Boolean(cursor));
  return {
    members: resultPage.items,
    previousCursor: resultPage.previousCursor,
    nextCursor: resultPage.nextCursor,
  };
}
