"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFinancialAdmin } from "@/lib/access";
import { enforceActionRateLimit } from "@/lib/enforce-action-rate-limit";
import { transitionRetopupRequest } from "@/server/retopup";
import { pageQuery } from "@/lib/pagination";

export async function startRetopupReviewAction(formData: FormData) {
  const session = await requireFinancialAdmin();
  await enforceActionRateLimit(session.user.id, "operations");
  const page = pageQuery("retopupsPage", formData.get("retopupsPage"));
  const requestId = z.string().uuid().safeParse(formData.get("requestId"));
  if (!requestId.success) redirect("/admin/records?error=retopup");
  const result = await transitionRetopupRequest({
    requestId: requestId.data, actorUserId: session.user.id, action: "REVIEW_STARTED",
  });
  if (result === "REVIEW_STARTED" || result === "DUPLICATE") {
    redirect(`/admin/records?updated=retopup${page}`);
  }
  redirect("/admin/records?error=retopup");
}
