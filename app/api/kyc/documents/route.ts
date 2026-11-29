import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { auditLogs, kycDocuments, kycSubmissions } from "@/db/schema";
import { getAuth } from "@/lib/auth";
import { consumeActionLimit } from "@/lib/action-rate-limit";
import { writeKycDocument, removeKycDocument } from "@/server/kyc-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const maxFileSize = 5 * 1024 * 1024;
const maxRequestSize = maxFileSize + 64 * 1024;
const acceptedMimeTypes = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);

function hasApprovedCollectionConfiguration(): boolean {
  return (
    process.env.KYC_DOCUMENTS_ENABLED === "true" &&
    process.env.KYC_PRIVACY_APPROVED === "true" &&
    process.env.KYC_COMPLIANCE_APPROVED === "true"
  );
}

function matchesFileSignature(mimeType: string, content: Uint8Array): boolean {
  if (mimeType === "application/pdf") {
    return Buffer.from(content).subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (mimeType === "image/jpeg") {
    return content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return Buffer.from(content)
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  return false;
}

async function readLimitedBody(request: Request): Promise<Buffer | null> {
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxRequestSize) {
    return null;
  }
  if (!request.body) {
    return null;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxRequestSize) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const configuredOrigin = process.env.BETTER_AUTH_URL;
  if (!configuredOrigin || request.headers.get("origin") !== new URL(configuredOrigin).origin) {
    return jsonError("Request origin is not allowed.", 403);
  }
  if (!hasApprovedCollectionConfiguration()) {
    return jsonError(
      "KYC document collection is disabled pending privacy, compliance, and provider approval.",
      503,
    );
  }
  if (!process.env.KYC_ENCRYPTION_KEY) {
    return jsonError("Encrypted document storage is not configured.", 503);
  }

  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session || session.user.accountStatus !== "ACTIVE") {
    return jsonError("Authentication is required.", 401);
  }
  const db = getDb();
  if (!(await consumeActionLimit((query) => db.execute(query), session.user.id, "client"))) {
    return jsonError("Too many requests.", 429);
  }

  const body = await readLimitedBody(request);
  if (!body) {
    return jsonError("The upload exceeds the 5 MB limit.", 413);
  }
  let formData: FormData;
  try {
    formData = await new Request(request.url, {
      method: "POST",
      headers: request.headers,
      body: new Uint8Array(body),
    }).formData();
  } catch {
    return jsonError("The multipart upload is malformed.", 400);
  }
  const submissionId = formData.get("submissionId");
  const category = formData.get("category");
  const file = formData.get("file");
  if (
    typeof submissionId !== "string" ||
    (category !== "SUPPORTING_DOCUMENT" && category !== "PASSPORT") ||
    !(file instanceof File)
  ) {
    return jsonError("A valid submission, category, and document are required.", 400);
  }
  if (
    category === "PASSPORT" &&
    !(
      process.env.KYC_PASSPORT_COLLECTION_ENABLED === "true" &&
      process.env.KYC_PRIVACY_APPROVED === "true" &&
      process.env.KYC_COMPLIANCE_APPROVED === "true"
    )
  ) {
    return jsonError("Passport collection is disabled pending explicit approval.", 403);
  }
  if (file.size < 1 || file.size > maxFileSize || !acceptedMimeTypes.has(file.type)) {
    return jsonError("Only PDF, JPEG, or PNG files up to 5 MB are accepted.", 400);
  }

  const content = Buffer.from(await file.arrayBuffer());
  if (!matchesFileSignature(file.type, content)) {
    return jsonError("The document content does not match its declared file type.", 400);
  }

  const submission = await db
    .select({ id: kycSubmissions.id })
    .from(kycSubmissions)
    .where(
      and(
        eq(kycSubmissions.id, submissionId),
        eq(kycSubmissions.userId, session.user.id),
        inArray(kycSubmissions.status, ["REQUESTED", "UNDER_REVIEW"]),
      ),
    )
    .limit(1);
  if (!submission[0]) {
    return jsonError("The KYC submission is not available.", 404);
  }

  const storageKey = randomUUID();
  await writeKycDocument(storageKey, content);
  try {
    await db.transaction(async (tx) => {
      await tx.insert(kycDocuments).values({
        id: randomUUID(),
        submissionId,
        storageKey,
        category,
        mimeType: file.type,
        sizeBytes: file.size,
        encrypted: true,
      });
      await tx.insert(auditLogs).values({
        id: randomUUID(),
        actorUserId: session.user.id,
        action: "KYC_DOCUMENT_UPLOADED",
        targetType: "kyc_submission",
        targetId: submissionId,
        metadata: { category, mimeType: file.type, sizeBytes: file.size },
      });
    });
  } catch (error) {
    await removeKycDocument(storageKey);
    throw error;
  }

  return NextResponse.json({ uploaded: true }, { status: 201 });
}
