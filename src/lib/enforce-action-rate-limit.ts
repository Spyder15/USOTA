import "server-only";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { consumeActionLimit } from "@/lib/action-rate-limit";

export async function enforceActionRateLimit(
  userId: string,
  category: "client" | "operations",
) {
  const db = getDb();
  if (!(await consumeActionLimit((query) => db.execute(query), userId, category))) {
    redirect("/rate-limited");
  }
}
