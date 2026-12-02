"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFinancialUser } from "@/lib/access";
import { parseCursor } from "@/lib/pagination";
import { parseSimulationAmount } from "@/lib/deposit-simulation";
import {
  cancelMemberDepositRequest,
  createMemberDepositRequest,
} from "@/server/deposit-workflow";

const requestSchema = z.object({
  amount: z.string().trim().min(1).max(80),
});

function formString(formData: FormData, key: string) {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry : "";
}

function cancellationLocation(formData: FormData, result: string) {
  const params = new URLSearchParams({ error: result });
  const cursor = formString(formData, "requestsCursor");
  if (parseCursor(cursor)) {
    params.set("requestsCursor", cursor);
    const direction = formString(formData, "requestsDirection");
    if (direction === "next" || direction === "previous") params.set("requestsDirection", direction);
  }
  return `/dashboard/deposits?${params.toString()}`;
}

export async function createDepositRequestAction(formData: FormData) {
  const session = await requireFinancialUser();
  const parsed = requestSchema.safeParse({
    amount: formString(formData, "amount"),
  });
  if (!parsed.success) {
    redirect("/dashboard/deposits?error=invalid-amount");
  }
  let amountBaseUnits: string;
  try {
    amountBaseUnits = parseSimulationAmount(parsed.data.amount);
  } catch {
    redirect("/dashboard/deposits?error=invalid-amount");
  }
  try {
    await createMemberDepositRequest({
      userId: session.user.id,
      amountBaseUnits,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Simulation-only deposit requests are unavailable")
    ) {
      redirect("/dashboard/deposits?error=simulation-disabled");
    }
    throw error;
  }
  redirect("/dashboard/deposits?notice=request-created");
}

export async function cancelDepositRequestAction(formData: FormData) {
  const session = await requireFinancialUser();
  const requestId = z.string().uuid().safeParse(formString(formData, "requestId"));
  if (!requestId.success) {
    redirect(cancellationLocation(formData, "invalid-request"));
  }
  const result = await cancelMemberDepositRequest({
    requestId: requestId.data,
    userId: session.user.id,
  });
  if (result === "CANCELLED") {
    const params = new URLSearchParams({ notice: "request-cancelled" });
    const cursor = formString(formData, "requestsCursor");
    if (parseCursor(cursor)) {
      params.set("requestsCursor", cursor);
      const direction = formString(formData, "requestsDirection");
      if (direction === "next" || direction === "previous") params.set("requestsDirection", direction);
    }
    redirect(`/dashboard/deposits?${params.toString()}`);
  }
  redirect(cancellationLocation(formData, result === "NOT_FOUND" ? "request-not-found" : "not-cancellable"));
}
