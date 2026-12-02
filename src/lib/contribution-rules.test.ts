import { describe, expect, it } from "vitest";
import { crowdfundingCapBases, isEligibleCrowdfundingContribution } from "./contribution-rules";

describe("crowdfunding contribution eligibility", () => {
  it.each([
    ["499999999", 6, "USDT", false],
    ["500000000", 6, "USDT", true],
    ["5000000000", 6, "USDT", true],
    ["5000000001", 6, "USDT", false],
    ["500", 0, "USDT", true],
    ["500000000", 6, "OTHER", false],
    ["-500", 0, "USDT", false],
    ["500", 37, "USDT", false],
  ])("validates %s at %i decimals for %s", (amountBaseUnits, tokenDecimals, assetCode, expected) => {
    expect(isEligibleCrowdfundingContribution({ amountBaseUnits, tokenDecimals, assetCode })).toBe(expected);
  });

  it("calculates cap bases from crowdfunding principal without mixing token identities or founding accounts", () => {
    const token = { assetCode: "USDT", tokenDecimals: 6, network: "net-a", tokenContract: "token-a" };
    const totals = crowdfundingCapBases([
      { ...token, phase: "CROWDFUNDING", principalBaseUnits: "500000000" },
      { ...token, phase: "CROWDFUNDING", principalBaseUnits: "1000000000" },
      { ...token, phase: "FOUNDING", principalBaseUnits: "3000000000" },
      { ...token, phase: "CROWDFUNDING", principalBaseUnits: "499999999" },
      { ...token, network: "net-b", phase: "CROWDFUNDING", principalBaseUnits: "500000000" },
    ]);
    expect(totals).toHaveLength(2);
    expect(totals.find((item) => item.network === "net-a")).toMatchObject({
      selfInvestmentBaseUnits: 1_500_000_000n, capBaseUnits: 4_500_000_000n,
    });
    expect(totals.find((item) => item.network === "net-b")?.capBaseUnits).toBe(1_500_000_000n);
  });
});
