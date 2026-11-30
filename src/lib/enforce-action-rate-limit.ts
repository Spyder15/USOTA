import "server-only";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { isExperimentalMysqlIdentityEnabled } from "@/db/mysql-auth";
import { getTravelMysqlPool } from "@/db/mysql-travel";
import { consumeActionLimit, consumeMysqlActionLimit } from "@/lib/action-rate-limit";

export async function enforceActionRateLimit(
  userId: string,
  category: "client" | "operations",
) {
  const allowed = isExperimentalMysqlIdentityEnabled()
    ? await consumeMysqlActionLimit(getTravelMysqlPool(), userId, category)
    : await consumeActionLimit((query) => getDb().execute(query), userId, category);
  if (!allowed) {
    redirect("/rate-limited");
  }
}
