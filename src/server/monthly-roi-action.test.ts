import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireFinancialAdmin: vi.fn(),
  enforceActionRateLimit: vi.fn(),
  createMonthlyRoiDraft: vi.fn(),
  updateMonthlyRoiInput: vi.fn(),
}));
vi.mock("@/lib/access", () => ({ requireFinancialAdmin: mocks.requireFinancialAdmin }));
vi.mock("@/lib/enforce-action-rate-limit", () => ({ enforceActionRateLimit: mocks.enforceActionRateLimit }));
vi.mock("@/server/monthly-roi", () => ({
  createMonthlyRoiDraft: mocks.createMonthlyRoiDraft, updateMonthlyRoiInput: mocks.updateMonthlyRoiInput,
}));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));

import { createMonthlyRoiAction, updateMonthlyRoiAction } from "@app/admin/monthly-roi/actions";

describe("monthly ROI action authorization", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireFinancialAdmin.mockResolvedValue({ user: { id: "admin-id" } });
  });
  it("denies unauthenticated or non-admin actors before any write", async () => {
    mocks.requireFinancialAdmin.mockRejectedValue(new Error("redirect:/forbidden"));
    await expect(createMonthlyRoiAction(new FormData())).rejects.toThrow("redirect:/forbidden");
    await expect(updateMonthlyRoiAction(new FormData())).rejects.toThrow("redirect:/forbidden");
    expect(mocks.createMonthlyRoiDraft).not.toHaveBeenCalled();
    expect(mocks.updateMonthlyRoiInput).not.toHaveBeenCalled();
  });
  it("uses the authenticated admin identity and redirects duplicate periods to their preview", async () => {
    const form = new FormData();
    form.set("period", "2026-02");
    form.set("inputKind", "PERCENT");
    form.set("value", "-0.5");
    form.set("reason", "Synthetic performance");
    form.set("actorUserId", "other-admin");
    mocks.createMonthlyRoiDraft.mockResolvedValue("DUPLICATE");
    await expect(createMonthlyRoiAction(form)).rejects.toThrow("redirect:/admin/monthly-roi?period=2026-02&notice=duplicate");
    expect(mocks.createMonthlyRoiDraft).toHaveBeenCalledWith({
      period: "2026-02", inputKind: "PERCENT", value: "-0.5", reason: "Synthetic performance", actorUserId: "admin-id",
    });
  });
  it("rejects malformed periods before invoking the service", async () => {
    const form = new FormData();
    form.set("period", "2026-13");
    form.set("inputKind", "PERCENT");
    form.set("value", "1");
    form.set("reason", "Synthetic performance");
    await expect(createMonthlyRoiAction(form)).rejects.toThrow("redirect:/admin/monthly-roi?error=invalid");
    expect(mocks.createMonthlyRoiDraft).not.toHaveBeenCalled();
  });
});
