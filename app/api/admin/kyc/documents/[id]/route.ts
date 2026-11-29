import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { auditLogs, kycDocuments, kycSubmissions } from "@/db/schema";
import { getCurrentSession } from "@/lib/access";
import { consumeActionLimit } from "@/lib/action-rate-limit";
import { isAdminRole } from "@/lib/authorization";
import { readKycDocument } from "@/server/kyc-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  if (!isAdminRole(session.user.role)) {
    return NextResponse.json({ error: "Administrator access required." }, { status: 403 });
  }
  if (session.user.accountStatus !== "ACTIVE") {
    return NextResponse.json({ error: "Active administrator access required." }, { status: 403 });
  }
  if (!session.user.twoFactorEnabled || !session.session.mfaVerified) {
    return NextResponse.json({ error: "Multi-factor authentication required." }, { status: 403 });
  }
  const db = getDb();
  if (!(await consumeActionLimit((query) => db.execute(query), session.user.id, "operations"))) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  }

  const { id } = await params;
  const rows = await db
    .select({
      id: kycDocuments.id,
      storageKey: kycDocuments.storageKey,
      mimeType: kycDocuments.mimeType,
      submissionId: kycSubmissions.id,
    })
    .from(kycDocuments)
    .innerJoin(kycSubmissions, eq(kycDocuments.submissionId, kycSubmissions.id))
    .where(eq(kycDocuments.id, id))
    .limit(1);
  const document = rows[0];
  if (!document) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  const content = await readKycDocument(document.storageKey);
  await db.insert(auditLogs).values({
    id: randomUUID(),
    actorUserId: session.user.id,
    action: "KYC_DOCUMENT_ACCESSED",
    targetType: "kyc_document",
    targetId: document.id,
    metadata: { submissionId: document.submissionId },
  });

  return new Response(new Uint8Array(content), {
    status: 200,
    headers: {
      "Content-Type": document.mimeType,
      "Content-Disposition": 'attachment; filename="kyc-document"',
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
