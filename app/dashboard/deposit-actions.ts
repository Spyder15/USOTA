"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/access";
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

export async function createDepositRequestAction(formData: FormData) {
  const session = await requireUser();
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
  const session = await requireUser();
  const requestId = z.string().uuid().safeParse(formString(formData, "requestId"));
  if (!requestId.success) {
    redirect("/dashboard/deposits?error=invalid-request");
  }
  const result = await cancelMemberDepositRequest({
    requestId: requestId.data,
    userId: session.user.id,
  });
  redirect(
    result === "CANCELLED"
      ? "/dashboard/deposits?notice=request-cancelled"
      : `/dashboard/deposits?error=${result === "NOT_FOUND" ? "request-not-found" : "not-cancellable"}`,
  );
}
