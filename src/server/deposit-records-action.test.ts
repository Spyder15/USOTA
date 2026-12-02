import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireFinancialAdmin: vi.fn(),
  enforceActionRateLimit: vi.fn(),
  reviewDeposit: vi.fn(),
}));
vi.mock("@/lib/access", () => ({ requireFinancialAdmin: mocks.requireFinancialAdmin, requireFinancialUser: vi.fn() }));
vi.mock("@/lib/enforce-action-rate-limit", () => ({ enforceActionRateLimit: mocks.enforceActionRateLimit }));
vi.mock("@/server/deposit-records", () => ({ reviewDeposit: mocks.reviewDeposit }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));

import { reviewDepositRecord } from "@app/admin/actions";

describe("deposit review action", () => {
  const form = (status: string, reason?: string) => {
    const data = new FormData();
    data.set("recordId", "1f1cbbd6-6b81-4a46-9e1b-6e9a80e5d7ab");
    data.set("status", status);
    data.set("actorUserId", "spoofed");
    if (reason) data.set("reason", reason);
    return data;
  };
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireFinancialAdmin.mockResolvedValue({ user: { id: "authenticated-admin" } });
  });
  it("denies unauthorized users before invoking review", async () => {
    mocks.requireFinancialAdmin.mockRejectedValue(new Error("redirect:/forbidden"));
    await expect(reviewDepositRecord(form("UNDER_REVIEW"))).rejects.toThrow("redirect:/forbidden");
    expect(mocks.reviewDeposit).not.toHaveBeenCalled();
  });
  it("rejects confirmation and failures without an allowed reason", async () => {
    for (const data of [form("CONFIRMED"), form("FAILED"), form("FAILED", "other")]) {
      await expect(reviewDepositRecord(data)).rejects.toThrow("redirect:/admin/records?error=invalid");
    }
    expect(mocks.reviewDeposit).not.toHaveBeenCalled();
  });
  it("uses the authenticated actor and reports a duplicate without writing again", async () => {
    mocks.reviewDeposit.mockResolvedValue("DUPLICATE");
    await expect(reviewDepositRecord(form("FAILED", "CONFLICT"))).rejects.toThrow("redirect:/admin/records?updated=deposit-duplicate");
    expect(mocks.reviewDeposit).toHaveBeenCalledWith({
      recordId: "1f1cbbd6-6b81-4a46-9e1b-6e9a80e5d7ab", status: "FAILED",
      reason: "CONFLICT", actorUserId: "authenticated-admin",
    });
  });
  it("reports a conflicting failure reason instead of treating it as a replay", async () => {
    mocks.reviewDeposit.mockResolvedValue("CONFLICT");
    await expect(reviewDepositRecord(form("FAILED", "OTHER"))).rejects.toThrow("redirect:/admin/records?error=deposit-conflict");
  });
});
