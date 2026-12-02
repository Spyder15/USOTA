"use server";

import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import {
  auditLogs,
  kycSubmissions,
  sessions,
  users,
  withdrawalRecords,
} from "@/db/schema";
import { requireFinancialAdmin, requireFinancialUser } from "@/lib/access";
import { enforceActionRateLimit } from "@/lib/enforce-action-rate-limit";
import { kycRejectionReasons } from "@/lib/kyc-identity";
import {
  canManageAccount,
  canReviewKyc,
  canReviewWithdrawal,
} from "@/lib/authorization";
import { reviewDeposit } from "@/server/deposit-records";
import { pageQuery } from "@/lib/pagination";

const userStatusInput = z.object({
  userId: z.string().uuid(),
  status: z.enum(["ACTIVE", "SUSPENDED"]),
});

const kycReviewInput = z.object({
  submissionId: z.string().uuid(),
  status: z.enum(["UNDER_REVIEW", "REJECTED"]),
  reason: z.enum(["INCOMPLETE", "UNREVIEWABLE", "OTHER"]).optional(),
}).refine((value) => value.status !== "REJECTED" || Boolean(value.reason));

const depositReviewInput = z.object({
  recordId: z.string().uuid(),
  status: z.enum(["UNDER_REVIEW", "FAILED"]),
  reason: z.enum(["INCOMPLETE", "CONFLICT", "OTHER"]).optional(),
}).refine((value) => value.status !== "FAILED" || Boolean(value.reason));

const withdrawalReviewInput = z.object({
  recordId: z.string().uuid(),
  status: z.enum(["UNDER_REVIEW", "REJECTED"]),
});

function value(formData: FormData, key: string): string {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry : "";
}

export async function setUserAccountStatus(formData: FormData) {
  const actor = await requireFinancialAdmin();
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

  const query = new URLSearchParams(changed ? { updated: "1" } : { error: "not-found" });
  const search = value(formData, "q").trim().slice(0, 100);
  if (search) query.set("q", search);
  const page = pageQuery("page", formData.get("page"));
  redirect(`/admin/users?${query.toString()}${page}`);
}

export async function submitKycRequest() {
  const session = await requireFinancialUser();
  await enforceActionRateLimit(session.user.id, "client");
  if (session.user.kycStatus === "APPROVED") {
    redirect("/dashboard/kyc?error=already-approved");
  }

  const db = getDb();
  const inserted = await db.transaction(async (tx) => {
    const [currentUser] = await tx.select({ status: users.kycStatus, accountStatus: users.accountStatus })
      .from(users).where(eq(users.id, session.user.id)).for("update").limit(1);
    if (!currentUser || currentUser.status === "APPROVED" || currentUser.accountStatus !== "ACTIVE") return false;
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
  const actor = await requireFinancialAdmin();
  await enforceActionRateLimit(actor.user.id, "operations");
  const parsed = kycReviewInput.safeParse({
    submissionId: value(formData, "submissionId"),
    status: value(formData, "status"),
    reason: value(formData, "reason") || undefined,
  });
  if (!parsed.success) {
    redirect("/admin/kyc?error=invalid");
  }

  const db = getDb();
  const changed = await db.transaction(async (tx) => {
    const [owner] = await tx.select({ userId: kycSubmissions.userId }).from(kycSubmissions)
      .where(eq(kycSubmissions.id, parsed.data.submissionId)).limit(1);
    if (!owner) return false;
    await tx.select({ id: users.id }).from(users).where(eq(users.id, owner.userId)).for("update").limit(1);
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
        reviewNote: parsed.data.status === "REJECTED" && parsed.data.reason
          ? kycRejectionReasons[parsed.data.reason] : null,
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
      metadata: { status: parsed.data.status, ...(parsed.data.status === "REJECTED" ? { reason: parsed.data.reason } : {}) },
    });
    return true;
  });

  const target = changed ? "/admin/kyc?updated=1" : "/admin/kyc?error=not-reviewable";
  redirect(`${target}${pageQuery("page", formData.get("page"))}`);
}

export async function reviewDepositRecord(formData: FormData) {
  const actor = await requireFinancialAdmin();
  await enforceActionRateLimit(actor.user.id, "operations");
  const parsed = depositReviewInput.safeParse({
    recordId: value(formData, "recordId"),
    status: value(formData, "status"),
    reason: value(formData, "reason") || undefined,
  });
  if (!parsed.success) {
    redirect("/admin/records?error=invalid");
  }

  const result = await reviewDeposit({ ...parsed.data, actorUserId: actor.user.id });
  const target = result === "UPDATED" ? "/admin/records?updated=deposit" :
    result === "DUPLICATE" ? "/admin/records?updated=deposit-duplicate" :
    result === "CONFLICT" ? "/admin/records?error=deposit-conflict" : "/admin/records?error=not-reviewable";
  redirect(`${target}${pageQuery("depositsPage", formData.get("depositsPage"))}`);
}

export async function reviewWithdrawalRecord(formData: FormData) {
  const actor = await requireFinancialAdmin();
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

  const target = changed ? "/admin/records?updated=1" : "/admin/records?error=not-reviewable";
  redirect(`${target}${pageQuery("withdrawalsPage", formData.get("withdrawalsPage"))}`);
}
