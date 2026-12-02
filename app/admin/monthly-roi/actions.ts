"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFinancialAdmin } from "@/lib/access";
import { enforceActionRateLimit } from "@/lib/enforce-action-rate-limit";
import { createMonthlyRoiDraft, updateMonthlyRoiInput } from "@/server/monthly-roi";

const draftSchema = z.object({
  period: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
  inputKind: z.enum(["PERCENT", "USDT_AMOUNT"]),
  value: z.string().trim().min(1).max(80),
  reason: z.string().trim().min(10).max(500),
});

export async function createMonthlyRoiAction(formData: FormData) {
  const session = await requireFinancialAdmin();
  await enforceActionRateLimit(session.user.id, "operations");
  const parsed = draftSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect("/admin/monthly-roi?error=invalid");
  let result;
  try {
    result = await createMonthlyRoiDraft({ ...parsed.data, actorUserId: session.user.id });
  } catch (error) {
    if (error instanceof RangeError) redirect("/admin/monthly-roi?error=invalid");
    throw error;
  }
  if (result === "FORBIDDEN") redirect("/forbidden");
  redirect(`/admin/monthly-roi?period=${parsed.data.period}&notice=${result === "CREATED" ? "created" : "duplicate"}`);
}

export async function updateMonthlyRoiAction(formData: FormData) {
  const session = await requireFinancialAdmin();
  await enforceActionRateLimit(session.user.id, "operations");
  const parsed = z.object({
    closingId: z.string().uuid(),
    period: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
    revision: z.string().regex(/^(0|[1-9]\d{0,8})$/),
    action: z.enum(["REVISED", "FINALIZED", "CORRECTED"]),
    inputKind: z.enum(["PERCENT", "USDT_AMOUNT"]).optional(),
    value: z.string().trim().max(80).optional(),
    reason: z.string().trim().min(10).max(500),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect("/admin/monthly-roi?error=invalid");
  let result;
  try {
    result = await updateMonthlyRoiInput({
      closingId: parsed.data.closingId, actorUserId: session.user.id,
      expectedRevision: Number(parsed.data.revision), action: parsed.data.action,
      inputKind: parsed.data.inputKind, value: parsed.data.value, reason: parsed.data.reason,
    });
  } catch (error) {
    if (error instanceof RangeError || (error instanceof Error && error.message === "Invalid input type.")) {
      redirect(`/admin/monthly-roi?period=${parsed.data.period}&error=invalid`);
    }
    throw error;
  }
  if (result === "FORBIDDEN") redirect("/forbidden");
  const failed = result === "STALE" || result === "INVALID_STATE" || result === "NOT_FOUND";
  redirect(`/admin/monthly-roi?period=${parsed.data.period}&${failed ? "error=stale" : "notice=saved"}`);
}
