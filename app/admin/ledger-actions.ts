"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/access";
import { canPostFinancialLedger } from "@/lib/authorization";
import {
  decideBusinessRuleVersion,
  postConfirmedDeposit,
  proposeBusinessRuleVersion,
  recordManualAdjustment,
} from "@/server/ledger";

const depositPostingSchema = z.object({
  depositRecordId: z.string().uuid(),
  phase: z.enum(["FOUNDING", "CROWDFUNDING"]),
  reason: z.string().trim().min(10).max(500),
});

const adjustmentSchema = z.object({
  debitAccountId: z.string().uuid(),
  creditAccountId: z.string().uuid(),
  amountBaseUnits: z.string().regex(/^[1-9]\d{0,77}$/),
  reference: z.string().trim().min(3).max(200),
  reason: z.string().trim().min(10).max(500),
  idempotencyKey: z.string().uuid(),
});

const ruleProposalSchema = z.object({
  ruleId: z.string().min(1).max(100),
  value: z.string().trim().min(1).max(1000),
  status: z.enum([
    "CONFIRMED",
    "PENDING_CLARIFICATION",
    "DISABLED_PENDING_APPROVAL",
  ]),
  note: z.string().trim().max(1000),
  reason: z.string().trim().min(10).max(500),
});

const ruleDecisionSchema = z.object({
  versionId: z.string().uuid(),
  decision: z.enum(["APPROVED", "REJECTED"]),
  reason: z.string().trim().min(10).max(500),
});

function formString(formData: FormData, key: string) {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry : "";
}

export async function postVerifiedDepositAction(formData: FormData) {
  const actor = await requireAdmin();
  if (!canPostFinancialLedger(actor.user.role)) {
    redirect("/forbidden");
  }
  const parsed = depositPostingSchema.safeParse({
    depositRecordId: formString(formData, "depositRecordId"),
    phase: formString(formData, "phase"),
    reason: formString(formData, "reason"),
  });
  if (!parsed.success) {
    redirect("/admin/ledger?error=invalid-deposit-posting");
  }
  try {
    const result = await postConfirmedDeposit({
      ...parsed.data,
      actorUserId: actor.user.id,
    });
    redirect(
      result.result === "POSTED"
        ? "/admin/ledger?notice=deposit-posted"
        : "/admin/ledger?notice=deposit-already-posted",
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Financial ledger writes are disabled."
    ) {
      redirect("/admin/ledger?error=ledger-writes-disabled");
    }
    if (
      error instanceof Error &&
      error.message.startsWith("Only independently confirmed deposits")
    ) {
      redirect("/admin/ledger?error=deposit-not-verified");
    }
    throw error;
  }
}

export async function recordManualAdjustmentAction(formData: FormData) {
  const actor = await requireAdmin();
  if (!canPostFinancialLedger(actor.user.role)) {
    redirect("/forbidden");
  }
  const parsed = adjustmentSchema.safeParse({
    debitAccountId: formString(formData, "debitAccountId"),
    creditAccountId: formString(formData, "creditAccountId"),
    amountBaseUnits: formString(formData, "amountBaseUnits"),
    reference: formString(formData, "reference"),
    reason: formString(formData, "reason"),
    idempotencyKey: formString(formData, "idempotencyKey"),
  });
  if (!parsed.success) {
    redirect("/admin/ledger?error=invalid-adjustment");
  }
  try {
    const result = await recordManualAdjustment({
      ...parsed.data,
      actorUserId: actor.user.id,
    });
    redirect(
      result.result === "POSTED"
        ? "/admin/ledger?notice=adjustment-posted"
        : "/admin/ledger?notice=adjustment-duplicate",
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Financial ledger writes are disabled."
    ) {
      redirect("/admin/ledger?error=ledger-writes-disabled");
    }
    if (error instanceof Error && error.message.includes("token identity")) {
      redirect("/admin/ledger?error=accounts-must-match");
    }
    throw error;
  }
}

export async function proposeBusinessRuleAction(formData: FormData) {
  const actor = await requireAdmin();
  const parsed = ruleProposalSchema.safeParse({
    ruleId: formString(formData, "ruleId"),
    value: formString(formData, "value"),
    status: formString(formData, "status"),
    note: formString(formData, "note"),
    reason: formString(formData, "reason"),
  });
  if (!parsed.success) {
    redirect("/admin/rules?error=invalid-proposal");
  }
  try {
    await proposeBusinessRuleVersion({
      ...parsed.data,
      actorUserId: actor.user.id,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Confirmed rule proposals are disabled")
    ) {
      redirect("/admin/rules?error=confirmed-proposals-disabled");
    }
    throw error;
  }
  redirect("/admin/rules?notice=proposal-created");
}

export async function decideBusinessRuleAction(formData: FormData) {
  const actor = await requireAdmin();
  const parsed = ruleDecisionSchema.safeParse({
    versionId: formString(formData, "versionId"),
    decision: formString(formData, "decision"),
    reason: formString(formData, "reason"),
  });
  if (!parsed.success) {
    redirect("/admin/rules?error=invalid-decision");
  }
  try {
    await decideBusinessRuleVersion({
      ...parsed.data,
      actorUserId: actor.user.id,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Business rule approvals are disabled")
    ) {
      redirect("/admin/rules?error=approvals-disabled");
    }
    if (
      error instanceof Error &&
      error.message.startsWith("A rule proposer cannot approve")
    ) {
      redirect("/admin/rules?error=self-approval");
    }
    throw error;
  }
  redirect("/admin/rules?notice=decision-recorded");
}
