"use server";

import { redirect } from "next/navigation";
import { requireFinancialUser } from "@/lib/access";
import { enforceActionRateLimit } from "@/lib/enforce-action-rate-limit";
import { requestFoundingApplication, withdrawFoundingApplication } from "@/server/founding-applications";

export async function requestFoundingAction() {
  const session = await requireFinancialUser();
  await enforceActionRateLimit(session.user.id, "client");
  const result = await requestFoundingApplication(session.user.id);
  if (result === "ACCOUNT_INACTIVE") redirect("/account-suspended");
  redirect(`/dashboard/founding?result=${result}`);
}

export async function withdrawFoundingAction() {
  const session = await requireFinancialUser();
  await enforceActionRateLimit(session.user.id, "client");
  const result = await withdrawFoundingApplication(session.user.id);
  if (result === "ACCOUNT_INACTIVE") redirect("/account-suspended");
  redirect(`/dashboard/founding?result=${result}`);
}
