import { toNextJsHandler } from "better-auth/next-js";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLogs, sessions } from "@/db/schema";
import { getExperimentalMysqlAuthDb, isExperimentalMysqlIdentityEnabled } from "@/db/mysql-auth";
import { sessions as mysqlSessions } from "@/db/mysql-auth/schema";
import { getTravelMysqlPool } from "@/db/mysql-travel";
import { travelAudit } from "@/db/mysql-travel/schema";
import { consumeActionLimit, consumeMysqlActionLimit } from "@/lib/action-rate-limit";
import { getAuth } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return toNextJsHandler(getAuth()).GET(request);
}

export async function POST(request: Request) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  const verifyFactor = ["/api/auth/two-factor/verify-totp", "/api/auth/two-factor/verify-backup-code"].includes(path);
  if (
    ["/api/auth/two-factor/disable", "/api/auth/two-factor/get-totp-uri", "/api/auth/two-factor/generate-backup-codes"].includes(path)
  ) {
    return Response.json({ error: "This operation requires an approved recovery procedure." }, { status: 403 });
  }
  if (verifyFactor) {
    const body: unknown = await request.clone().json().catch(() => null);
    if (
      typeof body === "object" && body !== null &&
      (("trustDevice" in body && body.trustDevice === true) ||
       ("disableSession" in body && body.disableSession === true))
    ) return Response.json({ error: "Trusted devices are not supported." }, { status: 400 });
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (session) {
      const allowed = isExperimentalMysqlIdentityEnabled()
        ? await consumeMysqlActionLimit(getTravelMysqlPool(), session.user.id, "mfa")
        : await consumeActionLimit((query) => getDb().execute(query), session.user.id, "mfa");
      if (!allowed) {
        return Response.json({ error: "Too many attempts. Please try again later." }, { status: 429 });
      }
    }
  }
  const response = await toNextJsHandler(getAuth()).POST(request);
  if (
    response.ok && verifyFactor
  ) {
    const body: unknown = await response.clone().json();
    if (
      typeof body !== "object" || body === null ||
      !("token" in body) || typeof body.token !== "string" ||
      !("user" in body) || typeof body.user !== "object" || body.user === null ||
      !("id" in body.user) || typeof body.user.id !== "string"
    ) return response;

    const userId = body.user.id;
    const action = path.endsWith("verify-backup-code") ? "MFA_RECOVERY_CODE_USED" : "MFA_CODE_VERIFIED";
    if (isExperimentalMysqlIdentityEnabled()) {
      await getExperimentalMysqlAuthDb().transaction(async (tx) => {
        await tx.update(mysqlSessions).set({ mfaVerified: true }).where(
          and(eq(mysqlSessions.token, body.token as string), eq(mysqlSessions.userId, userId)),
        );
        await tx.insert(travelAudit).values({
          id: randomUUID(), actorUserId: userId, action, targetType: "user", targetId: userId,
          metadata: {}, createdAt: new Date(),
        });
      });
    } else {
      await getDb().transaction(async (tx) => {
        await tx.update(sessions).set({ mfaVerified: true }).where(
          and(eq(sessions.token, body.token as string), eq(sessions.userId, userId)),
        );
        await tx.insert(auditLogs).values({
          id: randomUUID(), actorUserId: userId, action, targetType: "user", targetId: userId, metadata: {},
        });
      });
    }
  }
  response.headers.set("Cache-Control", "no-store");
  return response;
}
