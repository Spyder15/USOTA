import { describe, expect, it } from "vitest";
import { summarizeLedger, type DashboardLedgerEntry } from "./dashboard";

function entry(
  partial: Partial<DashboardLedgerEntry> &
    Pick<DashboardLedgerEntry, "entryType" | "status" | "amountBaseUnits">,
): DashboardLedgerEntry {
  return {
    id: `${partial.entryType}-${partial.status}`,
    assetCode: "USDT",
    tokenDecimals: 6,
    network: "approved-test-network",
    tokenContract: "synthetic-token-contract",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...partial,
  };
}

describe("ledger summaries", () => {
  it("counts only verified ledger records in the matching token identity", () => {
    const summary = summarizeLedger([
      entry({ entryType: "DEPOSIT", status: "VERIFIED", amountBaseUnits: "1000000" }),
      entry({ entryType: "RETURN", status: "PENDING", amountBaseUnits: "250000" }),
      entry({ entryType: "RETURN", status: "VERIFIED", amountBaseUnits: "100000" }),
      entry({ entryType: "REFERRAL", status: "VERIFIED", amountBaseUnits: "30000" }),
      entry({ entryType: "REWARD", status: "VERIFIED", amountBaseUnits: "40000" }),
      entry({ entryType: "WITHDRAWAL", status: "VERIFIED", amountBaseUnits: "20000" }),
      entry({
        entryType: "DEPOSIT",
        status: "VERIFIED",
        amountBaseUnits: "500000",
        network: "different-test-network",
      }),
    ]);

    expect(summary).toHaveLength(2);
    const first = summary.find((item) => item.network === "approved-test-network");
    expect(first?.principalBaseUnits).toBe(1_000_000n);
    expect(first?.pendingReturnsBaseUnits).toBe(250_000n);
    expect(first?.verifiedReturnsBaseUnits).toBe(100_000n);
    expect(first?.referralEarningsBaseUnits).toBe(30_000n);
    expect(first?.approvedRewardsBaseUnits).toBe(40_000n);
    expect(first?.totalPaidBaseUnits).toBe(20_000n);
    expect(
      summary.find((item) => item.network === "different-test-network")
        ?.principalBaseUnits,
    ).toBe(500_000n);
  });

  it("keeps missing token identity distinct from literal network names", () => {
    const summary = summarizeLedger([
      entry({ entryType: "RETURN", status: "PENDING", amountBaseUnits: "10", network: null }),
      entry({ entryType: "RETURN", status: "PENDING", amountBaseUnits: "20", network: "pending" }),
    ]);
    expect(summary).toHaveLength(2);
    expect(summary.find((item) => item.network === null)?.pendingReturnsBaseUnits).toBe(10n);
    expect(summary.find((item) => item.network === "pending")?.pendingReturnsBaseUnits).toBe(20n);
  });
});
