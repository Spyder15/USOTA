"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFinancialAdmin } from "@/lib/access";
import { enforceActionRateLimit } from "@/lib/enforce-action-rate-limit";
import { allocateFoundingApplication, rejectFoundingApplication } from "@/server/founding-applications";

const reviewSchema = z.object({
  applicationId: z.string().uuid(),
  reason: z.string().trim().min(10).max(500),
  page: z.coerce.number().int().min(1).max(21474836),
});

async function review(formData: FormData, decision: "allocate" | "reject") {
  const session = await requireFinancialAdmin();
  await enforceActionRateLimit(session.user.id, "operations");
  const parsed = reviewSchema.safeParse({
    applicationId: formData.get("applicationId"),
    reason: formData.get("reason"),
    page: formData.get("page") ?? "1",
  });
  if (!parsed.success) redirect("/admin/founding?result=INVALID");
  const { page, ...fields } = parsed.data;
  const input = { ...fields, actorUserId: session.user.id };
  const result = decision === "allocate"
    ? await allocateFoundingApplication(input)
    : await rejectFoundingApplication(input);
  if (result === "FORBIDDEN") redirect("/forbidden");
  redirect(`/admin/founding?page=${page}&result=${result}`);
}

export async function allocateFoundingAction(formData: FormData) {
  return review(formData, "allocate");
}

export async function rejectFoundingAction(formData: FormData) {
  return review(formData, "reject");
}
