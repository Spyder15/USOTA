import { describe, expect, it } from "vitest";
import { kycIdentitySchema, kycStatusLabel } from "./kyc-identity";

describe("KYC identity input", () => {
  const valid = { fullName: "Synthetic Member", email: "member@example.invalid", phone: "+1 555 555 0199", passportNumber: "TEST-PASSPORT-123" };
  it("validates and normalizes required identity fields", () => {
    expect(kycIdentitySchema.parse(valid).phone).toBe("+15555550199");
    for (const invalid of [
      { ...valid, fullName: " " }, { ...valid, email: "invalid" },
      { ...valid, phone: "123" }, { ...valid, passportNumber: " " },
      { ...valid, passportNumber: "bad\nvalue" },
    ]) expect(kycIdentitySchema.safeParse(invalid).success).toBe(false);
  });
  it("distinguishes missing details from verification and rejection", () => {
    expect(kycStatusLabel("REQUESTED", false)).toContain("Action required");
    expect(kycStatusLabel("REQUESTED", true)).toContain("awaiting verification");
    expect(kycStatusLabel("APPROVED", true)).toBe("Verified");
    expect(kycStatusLabel("REJECTED", true)).toContain("Rejected");
  });
});
