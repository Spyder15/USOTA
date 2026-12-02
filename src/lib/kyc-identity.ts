import { z } from "zod";

export const kycIdentitySchema = z.object({
  fullName: z.string().trim().min(2).max(120).refine((value) => !/[\u0000-\u001f\u007f]/.test(value)),
  email: z.string().trim().max(254).email(),
  phone: z.string().trim().transform((value) => value.replace(/[\s().-]/g, ""))
    .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/)),
  passportNumber: z.string().trim().min(1).max(64).refine((value) => !/[\u0000-\u001f\u007f]/.test(value)),
});

export const kycRejectionReasons = {
  INCOMPLETE: "Required information is incomplete",
  UNREVIEWABLE: "Information could not be reviewed",
  OTHER: "Other review concern",
} as const;

export function kycStatusLabel(status: string, hasDetails: boolean) {
  if (status === "APPROVED") return "Verified";
  if (status === "REJECTED") return "Rejected · action required";
  if (status === "UNDER_REVIEW") return hasDetails ? "Awaiting verification · under review" : "Action required · identity details missing";
  if (status === "REQUESTED") return hasDetails ? "Submitted · awaiting verification" : "Action required · identity details missing";
  return "Action required · not submitted";
}
