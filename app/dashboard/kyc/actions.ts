"use server";

import { redirect } from "next/navigation";
import { requireFinancialUser } from "@/lib/access";
import { enforceActionRateLimit } from "@/lib/enforce-action-rate-limit";
import { submitKycIdentity } from "@/server/kyc-identity";

export async function submitKycIdentityAction(formData: FormData) {
  const session = await requireFinancialUser();
  await enforceActionRateLimit(session.user.id, "client");
  const result = await submitKycIdentity(session.user.id, {
    fullName: formData.get("fullName"), email: formData.get("email"),
    phone: formData.get("phone"), passportNumber: formData.get("passportNumber"),
  });
  if (result === "SUBMITTED") redirect("/dashboard/kyc?identity=submitted");
  redirect(`/dashboard/kyc?error=${result.toLowerCase()}`);
}
