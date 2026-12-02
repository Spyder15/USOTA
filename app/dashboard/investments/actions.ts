"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFinancialUser } from "@/lib/access";
import { enforceActionRateLimit } from "@/lib/enforce-action-rate-limit";
import { parseRetopupAmount } from "@/lib/retopup";
import { requestRetopup, transitionRetopupRequest } from "@/server/retopup";
import { pageQuery } from "@/lib/pagination";

export async function requestRetopupAction(formData: FormData) {
  const session = await requireFinancialUser();
  await enforceActionRateLimit(session.user.id, "operations");
  const amount = formData.get("amount");
  const key = z.string().uuid().safeParse(formData.get("idempotencyKey"));
  if (typeof amount !== "string" || !key.success) redirect("/dashboard/investments?error=invalid");
  try {
    parseRetopupAmount(amount);
  } catch {
    redirect("/dashboard/investments?error=invalid");
  }

  let result;
  try {
    result = await requestRetopup({ userId: session.user.id, amount, idempotencyKey: key.data });
  } catch (error) {
    if (error instanceof Error && error.message === "Request key already used for a different amount.") {
      redirect("/dashboard/investments?error=conflict");
    }
    if (error instanceof Error && error.message === "Active account required.") redirect("/account-suspended");
    throw error;
  }
  redirect(`/dashboard/investments?notice=${result.result === "REQUESTED" ? "requested" : "duplicate"}`);
}

export async function withdrawRetopupAction(formData: FormData) {
  const session = await requireFinancialUser();
  await enforceActionRateLimit(session.user.id, "operations");
  const requestId = z.string().uuid().safeParse(formData.get("requestId"));
  if (!requestId.success) redirect("/dashboard/investments?error=request-unavailable");
  const result = await transitionRetopupRequest({
    requestId: requestId.data, actorUserId: session.user.id, action: "WITHDRAWN",
  });
  if (result === "WITHDRAWN" || result === "DUPLICATE") {
    redirect(`/dashboard/investments?notice=withdrawn${pageQuery("retopupsPage", formData.get("retopupsPage"))}`);
  }
  redirect("/dashboard/investments?error=request-unavailable");
}
