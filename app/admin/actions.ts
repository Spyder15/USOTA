"use server";

import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import {
  auditLogs,
  depositRecords,
  kycSubmissions,
  sessions,
  users,
  withdrawalRecords,
} from "@/db/schema";
import { requireAdmin, requireUser } from "@/lib/access";
import { enforceActionRateLimit } from "@/lib/enforce-action-rate-limit";
import {
  canManageAccount,
  canReviewDeposit,
  canReviewKyc,
  canReviewWithdrawal,
} from "@/lib/authorization";

const userStatusInput = z.object({
  userId: z.string().uuid(),
  status: z.enum(["ACTIVE", "SUSPENDED"]),
});

const kycReviewInput = z.object({
  submissionId: z.string().uuid(),
  status: z.enum(["UNDER_REVIEW", "REJECTED"]),
});

const depositReviewInput = z.object({
  recordId: z.string().uuid(),
  status: z.enum(["UNDER_REVIEW", "FAILED"]),
});

const withdrawalReviewInput = z.object({
  recordId: z.string().uuid(),
  status: z.enum(["UNDER_REVIEW", "REJECTED"]),
});

function value(formData: FormData, key: string): string {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry : "";
}

export async function setUserAccountStatus(formData: FormData) {
  const actor = await requireAdmin();
  await enforceActionRateLimit(actor.user.id, "operations");
  const parsed = userStatusInput.safeParse({
    userId: value(formData, "userId"),
    status: value(formData, "status"),
  });
  if (!parsed.success) {
    redirect("/admin/users?error=invalid");
  }
  if (!canManageAccount(actor.user.role, actor.user.id, "user", parsed.data.userId)) {
    redirect("/admin/users?error=self");
  }

  const db = getDb();
  const changed = await db.transaction(async (tx) => {
    const updated = await tx
      .update(users)
      .set({ accountStatus: parsed.data.status, updatedAt: new Date() })
      .where(and(eq(users.id, parsed.data.userId), eq(users.role, "user")))
      .returning({ id: users.id });
    if (updated.length === 0) {
      return false;
    }

    if (parsed.data.status === "SUSPENDED") {
      await tx.delete(sessions).where(eq(sessions.userId, parsed.data.userId));
    }

    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: actor.user.id,
      action: "USER_ACCOUNT_STATUS_CHANGED",
      targetType: "user",
      targetId: parsed.data.userId,
      metadata: { status: parsed.data.status },
    });
    return true;
  });

  redirect(changed ? "/admin/users?updated=1" : "/admin/users?error=not-found");
}

export async function submitKycRequest() {
  const session = await requireUser();
  await enforceActionRateLimit(session.user.id, "client");
  if (session.user.kycStatus === "APPROVED") {
    redirect("/dashboard/kyc?error=already-approved");
  }

  const db = getDb();
  const inserted = await db.transaction(async (tx) => {
    const submission = await tx
      .insert(kycSubmissions)
      .values({
        id: randomUUID(),
        userId: session.user.id,
        status: "REQUESTED",
      })
      .onConflictDoNothing()
      .returning({ id: kycSubmissions.id });
    if (submission.length === 0) {
      return false;
    }

    await tx
      .update(users)
      .set({ kycStatus: "REQUESTED", updatedAt: new Date() })
      .where(eq(users.id, session.user.id));
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: session.user.id,
      action: "KYC_REVIEW_REQUESTED",
      targetType: "user",
      targetId: session.user.id,
      metadata: { documentCollectionEnabled: false },
    });
    return true;
  });

  redirect(inserted ? "/dashboard/kyc?submitted=1" : "/dashboard/kyc?error=existing");
}

export async function reviewKycSubmission(formData: FormData) {
  const actor = await requireAdmin();
  await enforceActionRateLimit(actor.user.id, "operations");
  const parsed = kycReviewInput.safeParse({
    submissionId: value(formData, "submissionId"),
    status: value(formData, "status"),
  });
  if (!parsed.success) {
    redirect("/admin/kyc?error=invalid");
  }

  const db = getDb();
  const changed = await db.transaction(async (tx) => {
    const currentRows = await tx
      .select({ status: kycSubmissions.status, userId: kycSubmissions.userId })
      .from(kycSubmissions)
      .where(eq(kycSubmissions.id, parsed.data.submissionId))
      .for("update")
      .limit(1);
    const current = currentRows[0];
    if (!current || !canReviewKyc(current.status, parsed.data.status)) {
      return false;
    }

    const updated = await tx
      .update(kycSubmissions)
      .set({
        status: parsed.data.status,
        reviewedAt: new Date(),
        reviewedBy: actor.user.id,
      })
      .where(
        and(
          eq(kycSubmissions.id, parsed.data.submissionId),
          eq(kycSubmissions.status, current.status),
        ),
      )
      .returning({ userId: kycSubmissions.userId });
    const submission = updated[0];
    if (!submission) {
      return false;
    }

    await tx
      .update(users)
      .set({ kycStatus: parsed.data.status, updatedAt: new Date() })
      .where(eq(users.id, submission.userId));
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: actor.user.id,
      action: "KYC_SUBMISSION_REVIEWED",
      targetType: "kyc_submission",
      targetId: parsed.data.submissionId,
      metadata: { status: parsed.data.status },
    });
    return true;
  });

  redirect(changed ? "/admin/kyc?updated=1" : "/admin/kyc?error=not-reviewable");
}

export async function reviewDepositRecord(formData: FormData) {
  const actor = await requireAdmin();
  await enforceActionRateLimit(actor.user.id, "operations");
  const parsed = depositReviewInput.safeParse({
    recordId: value(formData, "recordId"),
    status: value(formData, "status"),
  });
  if (!parsed.success) {
    redirect("/admin/records?error=invalid");
  }

  const changed = await getDb().transaction(async (tx) => {
    const currentRows = await tx
      .select({ status: depositRecords.status })
      .from(depositRecords)
      .where(eq(depositRecords.id, parsed.data.recordId))
      .for("update")
      .limit(1);
    const current = currentRows[0];
    if (!current || !canReviewDeposit(current.status, parsed.data.status)) {
      return false;
    }
    const updated = await tx
      .update(depositRecords)
      .set({ status: parsed.data.status, updatedAt: new Date() })
      .where(
        and(
          eq(depositRecords.id, parsed.data.recordId),
          eq(depositRecords.status, current.status),
        ),
      )
      .returning({ id: depositRecords.id });
    if (!updated[0]) {
      return false;
    }

    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: actor.user.id,
      action: "DEPOSIT_RECORD_REVIEWED",
      targetType: "deposit_record",
      targetId: parsed.data.recordId,
      metadata: { status: parsed.data.status },
    });
    return true;
  });

  redirect(changed ? "/admin/records?updated=1" : "/admin/records?error=not-reviewable");
}

export async function reviewWithdrawalRecord(formData: FormData) {
  const actor = await requireAdmin();
  await enforceActionRateLimit(actor.user.id, "operations");
  const parsed = withdrawalReviewInput.safeParse({
    recordId: value(formData, "recordId"),
    status: value(formData, "status"),
  });
  if (!parsed.success) {
    redirect("/admin/records?error=invalid");
  }

  const changed = await getDb().transaction(async (tx) => {
    const currentRows = await tx
      .select({ status: withdrawalRecords.status })
      .from(withdrawalRecords)
      .where(eq(withdrawalRecords.id, parsed.data.recordId))
      .for("update")
      .limit(1);
    const current = currentRows[0];
    if (!current || !canReviewWithdrawal(current.status, parsed.data.status)) {
      return false;
    }
    const updated = await tx
      .update(withdrawalRecords)
      .set({ status: parsed.data.status, updatedAt: new Date() })
      .where(
        and(
          eq(withdrawalRecords.id, parsed.data.recordId),
          eq(withdrawalRecords.status, current.status),
        ),
      )
      .returning({ id: withdrawalRecords.id });
    if (!updated[0]) {
      return false;
    }

    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: actor.user.id,
      action: "WITHDRAWAL_RECORD_REVIEWED",
      targetType: "withdrawal_record",
      targetId: parsed.data.recordId,
      metadata: { status: parsed.data.status },
    });
    return true;
  });

  redirect(changed ? "/admin/records?updated=1" : "/admin/records?error=not-reviewable");
}
