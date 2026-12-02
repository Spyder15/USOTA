"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFinancialAdmin } from "@/lib/access";
import {
  reviewExceptionalDepositRequest,
  runSimulatedDepositVerification,
} from "@/server/deposit-workflow";
import { isSimulatedDepositWorkflowAvailable } from "@/server/deposit-workflow";
import { parseCursor } from "@/lib/pagination";

function formString(formData: FormData, key: string) {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry : "";
}

function actionLocation(formData: FormData, key: "notice" | "error", value: string) {
  const params = new URLSearchParams({ [key]: value });
  const cursor = formString(formData, "cursor");
  if (parseCursor(cursor)) {
    params.set("cursor", cursor);
    const direction = formString(formData, "direction");
    if (direction === "next" || direction === "previous") params.set("direction", direction);
  }
  return `/admin/deposits?${params.toString()}`;
}

export async function runSimulatedVerificationAction(formData: FormData) {
  const actor = await requireFinancialAdmin();
  const requestId = z.string().uuid().safeParse(formString(formData, "requestId"));
  if (!requestId.success) {
    redirect(actionLocation(formData, "error", "invalid-request"));
  }
  if (!isSimulatedDepositWorkflowAvailable()) {
    redirect(actionLocation(formData, "error", "simulation-disabled"));
  }
  try {
    const result = await runSimulatedDepositVerification({
      requestId: requestId.data,
      actorUserId: actor.user.id,
    });
    redirect(
      actionLocation(formData, "notice", result === "VERIFIED_AND_RECORDED"
        ? "simulation-recorded"
        : result === "ALREADY_VERIFIED"
          ? "already-recorded"
          : `simulation-${result.toLowerCase()}`),
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("The development-only deposit simulator")
    ) {
      redirect(actionLocation(formData, "error", "simulation-disabled"));
    }
    if (
      error instanceof Error &&
      error.message.startsWith("Only requested or pending requests")
    ) {
      redirect(actionLocation(formData, "error", "request-not-pending"));
    }
    throw error;
  }
}

export async function reviewExceptionalDepositAction(formData: FormData) {
  const actor = await requireFinancialAdmin();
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
    redirect(actionLocation(formData, "error", "invalid-review"));
  }
  const changed = await reviewExceptionalDepositRequest({
    ...parsed.data,
    actorUserId: actor.user.id,
  });
  redirect(
    actionLocation(formData, changed ? "notice" : "error", changed ? "review-recorded" : "request-not-reviewable"),
  );
}
