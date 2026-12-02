import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { auditLogs, kycIdentityDetails, kycSubmissions, users } from "@/db/schema";
import { kycIdentitySchema } from "@/lib/kyc-identity";
import { decryptPii, encryptPii } from "@/lib/pii";

export function isKycIdentityCollectionEnabled() {
  return process.env.KYC_PASSPORT_COLLECTION_ENABLED === "true" &&
    process.env.KYC_PRIVACY_APPROVED === "true" &&
    process.env.KYC_COMPLIANCE_APPROVED === "true" &&
    Boolean(process.env.KYC_IDENTITY_ENCRYPTION_KEY);
}

export async function submitKycIdentity(userId: string, input: unknown, database?: AppDatabase) {
  if (!isKycIdentityCollectionEnabled()) return "DISABLED" as const;
  const parsed = kycIdentitySchema.safeParse(input);
  if (!parsed.success) return "INVALID" as const;
  const encryptedDetails = encryptPii(JSON.stringify(parsed.data), process.env.KYC_IDENTITY_ENCRYPTION_KEY!);
  return (database ?? getDb()).transaction(async (tx) => {
    const [user] = await tx.select({ status: users.kycStatus, accountStatus: users.accountStatus })
      .from(users).where(eq(users.id, userId)).for("update").limit(1);
    if (!user || user.accountStatus !== "ACTIVE" || user.status === "APPROVED") return "UNAVAILABLE" as const;
    let [submission] = await tx.select({ id: kycSubmissions.id }).from(kycSubmissions)
      .where(and(eq(kycSubmissions.userId, userId), inArray(kycSubmissions.status, ["REQUESTED", "UNDER_REVIEW"])))
      .limit(1);
    if (!submission) {
      [submission] = await tx.insert(kycSubmissions).values({
        id: randomUUID(), userId, status: "REQUESTED",
      }).onConflictDoNothing().returning({ id: kycSubmissions.id });
      if (!submission) return "DUPLICATE" as const;
      await tx.update(users).set({ kycStatus: "REQUESTED", updatedAt: new Date() }).where(eq(users.id, userId));
    }
    const [created] = await tx.insert(kycIdentityDetails).values({
      submissionId: submission.id, encryptedDetails,
    }).onConflictDoNothing().returning({ submissionId: kycIdentityDetails.submissionId });
    if (!created) return "DUPLICATE" as const;
    await tx.insert(auditLogs).values({
      id: randomUUID(), actorUserId: userId, action: "KYC_IDENTITY_SUBMITTED",
      targetType: "kyc_submission", targetId: submission.id,
    });
    return "SUBMITTED" as const;
  });
}

export async function accessKycIdentity(submissionId: string, actorUserId: string, database?: AppDatabase) {
  if (!isKycIdentityCollectionEnabled()) return null;
  return (database ?? getDb()).transaction(async (tx) => {
    const [actor] = await tx.select({ role: users.role, status: users.accountStatus }).from(users)
      .where(eq(users.id, actorUserId)).limit(1);
    if (!actor || actor.role !== "admin" || actor.status !== "ACTIVE") return null;
    const [details] = await tx.select({ encryptedDetails: kycIdentityDetails.encryptedDetails })
      .from(kycIdentityDetails).where(eq(kycIdentityDetails.submissionId, submissionId)).limit(1);
    if (!details) return null;
    const parsed = kycIdentitySchema.parse(JSON.parse(decryptPii(details.encryptedDetails, process.env.KYC_IDENTITY_ENCRYPTION_KEY!)));
    await tx.insert(auditLogs).values({
      id: randomUUID(), actorUserId, action: "KYC_IDENTITY_ACCESSED",
      targetType: "kyc_submission", targetId: submissionId,
    });
    return parsed;
  });
}
