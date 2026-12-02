import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/access";
import { consumeActionLimit } from "@/lib/action-rate-limit";
import { isAdminRole } from "@/lib/authorization";
import { isFinancialPortalEnabled } from "@/lib/financial-portal";
import { getDb } from "@/db";
import { accessKycIdentity } from "@/server/kyc-identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isFinancialPortalEnabled()) return NextResponse.json({ error: "Unavailable." }, { status: 404 });
  const origin = process.env.BETTER_AUTH_URL;
  if (!origin || request.headers.get("origin") !== new URL(origin).origin) {
    return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  }
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!isAdminRole(session.user.role) || session.user.accountStatus !== "ACTIVE" ||
      !session.user.twoFactorEnabled || !session.session.mfaVerified) {
    return NextResponse.json({ error: "MFA-authorized administrator required." }, { status: 403 });
  }
  const db = getDb();
  if (!(await consumeActionLimit((query) => db.execute(query), session.user.id, "operations"))) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  }
  const { id } = await params;
  const details = await accessKycIdentity(id, session.user.id, db);
  if (!details) return NextResponse.json({ error: "Identity details unavailable." }, { status: 404 });
  return NextResponse.json(details, {
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
