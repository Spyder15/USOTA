"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/access";
import {
  reviewExceptionalDepositRequest,
  runSimulatedDepositVerification,
} from "@/server/deposit-workflow";
import { isSimulatedDepositWorkflowAvailable } from "@/server/deposit-workflow";

function formString(formData: FormData, key: string) {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry : "";
}

export async function runSimulatedVerificationAction(formData: FormData) {
  const actor = await requireAdmin();
  const requestId = z.string().uuid().safeParse(formString(formData, "requestId"));
  if (!requestId.success) {
    redirect("/admin/deposits?error=invalid-request");
  }
  if (!isSimulatedDepositWorkflowAvailable()) {
    redirect("/admin/deposits?error=simulation-disabled");
  }
  try {
    const result = await runSimulatedDepositVerification({
      requestId: requestId.data,
      actorUserId: actor.user.id,
    });
    redirect(
      result === "VERIFIED_AND_RECORDED"
        ? "/admin/deposits?notice=simulation-recorded"
        : result === "ALREADY_VERIFIED"
          ? "/admin/deposits?notice=already-recorded"
          : `/admin/deposits?notice=simulation-${result.toLowerCase()}`,
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("The development-only deposit simulator")
    ) {
      redirect("/admin/deposits?error=simulation-disabled");
    }
    if (
      error instanceof Error &&
      error.message.startsWith("Only requested or pending requests")
    ) {
      redirect("/admin/deposits?error=request-not-pending");
    }
    throw error;
  }
}

export async function reviewExceptionalDepositAction(formData: FormData) {
  const actor = await requireAdmin();
  const parsed = z.object({
    requestId: z.string().uuid(),
    status: z.enum(["PENDING_VERIFICATION", "REJECTED"]),
    reason: z.string().trim().min(10).max(500),
  }).safeParse({
    requestId: formString(formData, "requestId"),
    status: formString(formData, "status"),
    reason: formString(formData, "reason"),
  });
  if (!parsed.success) {
    redirect("/admin/deposits?error=invalid-review");
  }
  const changed = await reviewExceptionalDepositRequest({
    ...parsed.data,
    actorUserId: actor.user.id,
  });
  redirect(
    changed
      ? "/admin/deposits?notice=review-recorded"
      : "/admin/deposits?error=request-not-reviewable",
  );
}
