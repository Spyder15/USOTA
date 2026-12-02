import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireFinancialUser: vi.fn(),
  requireFinancialAdmin: vi.fn(),
  getDashboardData: vi.fn(),
  getMemberLedgerPostings: vi.fn(),
  getAdminContributionHistory: vi.fn(),
  getAdminFinancialRecords: vi.fn(),
  getAdminRetopupRequests: vi.fn(),
  getAdminReferralRelationships: vi.fn(),
  getPendingReferralAssessments: vi.fn(),
  reverseManualAdjustment: vi.fn(),
}));
vi.mock("@/lib/access", () => ({
  requireFinancialUser: mocks.requireFinancialUser,
  requireFinancialAdmin: mocks.requireFinancialAdmin,
}));
vi.mock("@/server/dashboard", () => ({ getDashboardData: mocks.getDashboardData }));
vi.mock("@/server/ledger", () => ({
  getMemberLedgerPostings: mocks.getMemberLedgerPostings,
  getAdminContributionHistory: mocks.getAdminContributionHistory,
  reverseManualAdjustment: mocks.reverseManualAdjustment,
}));
vi.mock("@/server/admin", () => ({
  getAdminFinancialRecords: mocks.getAdminFinancialRecords,
  getAdminReferralRelationships: mocks.getAdminReferralRelationships,
}));
vi.mock("@/server/retopup", () => ({ getAdminRetopupRequests: mocks.getAdminRetopupRequests }));
vi.mock("@/server/referral-assessments", () => ({ getPendingReferralAssessments: mocks.getPendingReferralAssessments }));
vi.mock("@app/admin/actions", () => ({ reviewDepositRecord: vi.fn(), reviewWithdrawalRecord: vi.fn() }));
vi.mock("@/lib/enforce-action-rate-limit", () => ({ enforceActionRateLimit: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));

import ActivityPage from "@app/dashboard/activity/page";
import AdminRecordsPage from "@app/admin/records/page";
import AdminReferralsPage from "@app/admin/referrals/page";
import { reverseManualAdjustmentAction } from "@app/admin/ledger-actions";

describe("financial view and action authorization", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("uses the authenticated member and labels reversal references and posting time", async () => {
    mocks.requireFinancialUser.mockResolvedValue({ user: { id: "member-1" } });
    mocks.getDashboardData.mockResolvedValue({ deposits: [], withdrawals: [], ledgerEntries: [] });
    mocks.getMemberLedgerPostings.mockResolvedValue([{
      id: "posting-1", transactionId: "reversal-1", eventType: "REVERSAL",
      status: "POSTED", createdAt: new Date("2025-01-03T03:04:05.000Z"),
      direction: "DEBIT", amountBaseUnits: "1000000", assetCode: "USDT",
      tokenDecimals: 6, network: "test-network", tokenContract: "test-contract",
      originalTransactionId: "original-1",
    }]);
    const markup = renderToStaticMarkup(await ActivityPage({ searchParams: Promise.resolve({}) }));
    expect(mocks.getDashboardData).toHaveBeenCalledWith("member-1", { deposits: 1, withdrawals: 1, ledgerEntries: 1 });
    expect(mocks.getMemberLedgerPostings).toHaveBeenCalledWith("member-1", undefined, 1);
    expect(markup).toContain("2025-01-03T03:04:05.000Z");
    expect(markup).toContain("Ledger transaction: reversal-1");
    expect(markup).toContain("Reverses ledger transaction: original-1");
    expect(markup).toContain("not a payable or withdrawable balance");
  });

  it("denies admin pages and reversal before accessing financial data", async () => {
    mocks.requireFinancialAdmin.mockRejectedValue(new Error("redirect:/forbidden"));
    await expect(AdminRecordsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/forbidden");
    await expect(AdminReferralsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/forbidden");
    await expect(reverseManualAdjustmentAction(new FormData())).rejects.toThrow("redirect:/forbidden");
    expect(mocks.getAdminFinancialRecords).not.toHaveBeenCalled();
    expect(mocks.getAdminContributionHistory).not.toHaveBeenCalled();
    expect(mocks.getPendingReferralAssessments).not.toHaveBeenCalled();
    expect(mocks.reverseManualAdjustment).not.toHaveBeenCalled();
  });

  it("rejects a non-admin reversal even if a guard returns the wrong role", async () => {
    mocks.requireFinancialAdmin.mockResolvedValue({ user: { id: "member-1", role: "user" } });
    await expect(reverseManualAdjustmentAction(new FormData())).rejects.toThrow("redirect:/forbidden");
    expect(mocks.reverseManualAdjustment).not.toHaveBeenCalled();
  });

  it("labels the referral estimate as non-payable and shows its source references", async () => {
    mocks.requireFinancialAdmin.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    mocks.getAdminReferralRelationships.mockResolvedValue({ relationships: [], binaryTreeSettings: null });
    mocks.getPendingReferralAssessments.mockResolvedValue([{
      investmentId: "investment-1", ledgerTransactionId: "ledger-1", depositRecordId: "deposit-1",
      transactionHash: "chain-1", contributorId: "contributor-1", contributorName: "Contributor",
      sponsorId: "sponsor-1", sponsorName: "Sponsor", principalBaseUnits: "1000000",
      assetCode: "USDT", tokenDecimals: 6, network: "test-network", tokenContract: "test-contract",
      createdAt: new Date("2025-01-03T03:04:05.000Z"), estimate: { exactBaseUnits: 50000n },
    }]);
    const markup = renderToStaticMarkup(await AdminReferralsPage({ searchParams: Promise.resolve({}) }));
    expect(markup).toContain("5% gross assessment (not payable)");
    expect(markup).toContain("Ledger: ledger-1");
    expect(markup).toContain("Deposit: deposit-1");
    expect(markup).toContain("Investment: investment-1");
    expect(markup).toContain("Chain: chain-1");
    expect(markup).toContain("not earned commissions or payable balances");
  });
});
