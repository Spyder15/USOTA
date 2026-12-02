import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireFinancialUser: vi.fn(),
  requireFinancialAdmin: vi.fn(),
  enforceActionRateLimit: vi.fn(),
  requestRetopup: vi.fn(),
  transitionRetopupRequest: vi.fn(),
}));
vi.mock("@/lib/access", () => ({ requireFinancialUser: mocks.requireFinancialUser, requireFinancialAdmin: mocks.requireFinancialAdmin }));
vi.mock("@/lib/enforce-action-rate-limit", () => ({ enforceActionRateLimit: mocks.enforceActionRateLimit }));
vi.mock("@/server/retopup", () => ({ requestRetopup: mocks.requestRetopup, transitionRetopupRequest: mocks.transitionRetopupRequest }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => { throw new Error(`redirect:${path}`); },
}));

import { requestRetopupAction, withdrawRetopupAction } from "@app/dashboard/investments/actions";
import { startRetopupReviewAction } from "@app/admin/records/retopup-actions";

describe("re-top-up request authorization", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireFinancialUser.mockResolvedValue({ user: { id: "authenticated-member" } });
    mocks.requestRetopup.mockResolvedValue({ result: "REQUESTED" });
  });

  it("uses the authenticated member, not the submitted user id", async () => {
    const form = new FormData();
    form.set("userId", "another-member");
    form.set("amount", "500");
    form.set("idempotencyKey", "1f1cbbd6-6b81-4a46-9e1b-6e9a80e5d7ab");
    await expect(requestRetopupAction(form)).rejects.toThrow("redirect:/dashboard/investments?notice=requested");
    expect(mocks.requestRetopup).toHaveBeenCalledWith({
      userId: "authenticated-member", amount: "500",
      idempotencyKey: "1f1cbbd6-6b81-4a46-9e1b-6e9a80e5d7ab",
    });
  });

  it("does not write when access is denied", async () => {
    mocks.requireFinancialUser.mockRejectedValue(new Error("redirect:/login"));
    await expect(requestRetopupAction(new FormData())).rejects.toThrow("redirect:/login");
    expect(mocks.requestRetopup).not.toHaveBeenCalled();
  });

  it("rejects malformed amounts without writing", async () => {
    const form = new FormData();
    form.set("amount", "0");
    form.set("idempotencyKey", "1f1cbbd6-6b81-4a46-9e1b-6e9a80e5d7ab");
    await expect(requestRetopupAction(form)).rejects.toThrow("redirect:/dashboard/investments?error=invalid");
    expect(mocks.requestRetopup).not.toHaveBeenCalled();
  });

  it("uses the authenticated member for withdrawal and does not trust a submitted user id", async () => {
    const form = new FormData();
    form.set("requestId", "1f1cbbd6-6b81-4a46-9e1b-6e9a80e5d7ab");
    form.set("userId", "another-member");
    mocks.transitionRetopupRequest.mockResolvedValue("NOT_FOUND");
    await expect(withdrawRetopupAction(form)).rejects.toThrow("redirect:/dashboard/investments?error=request-unavailable");
    expect(mocks.transitionRetopupRequest).toHaveBeenCalledWith({
      requestId: "1f1cbbd6-6b81-4a46-9e1b-6e9a80e5d7ab", actorUserId: "authenticated-member", action: "WITHDRAWN",
    });
  });

  it("denies administrative triage before any write when admin access is denied", async () => {
    mocks.requireFinancialAdmin.mockRejectedValue(new Error("redirect:/forbidden"));
    await expect(startRetopupReviewAction(new FormData())).rejects.toThrow("redirect:/forbidden");
    expect(mocks.transitionRetopupRequest).not.toHaveBeenCalled();
  });

  it("starts review without approving eligibility", async () => {
    mocks.requireFinancialAdmin.mockResolvedValue({ user: { id: "admin-1" } });
    mocks.transitionRetopupRequest.mockResolvedValue("REVIEW_STARTED");
    const form = new FormData();
    form.set("requestId", "1f1cbbd6-6b81-4a46-9e1b-6e9a80e5d7ab");
    await expect(startRetopupReviewAction(form)).rejects.toThrow("redirect:/admin/records?updated=retopup");
    expect(mocks.transitionRetopupRequest).toHaveBeenCalledWith({
      requestId: "1f1cbbd6-6b81-4a46-9e1b-6e9a80e5d7ab", actorUserId: "admin-1", action: "REVIEW_STARTED",
    });
  });

  it("returns a reviewer to the request page without trusting an arbitrary URL", async () => {
    mocks.requireFinancialAdmin.mockResolvedValue({ user: { id: "admin-1" } });
    mocks.transitionRetopupRequest.mockResolvedValue("REVIEW_STARTED");
    const form = new FormData();
    form.set("requestId", "1f1cbbd6-6b81-4a46-9e1b-6e9a80e5d7ab");
    form.set("retopupsPage", "2");
    await expect(startRetopupReviewAction(form)).rejects.toThrow("redirect:/admin/records?updated=retopup&retopupsPage=2");
    form.set("retopupsPage", "2&other=1");
    await expect(startRetopupReviewAction(form)).rejects.toThrow("redirect:/admin/records?updated=retopup");
  });
});
