import { describe, expect, it } from "vitest";
import {
  buildSyntheticRuleScenarios,
  simulateProposedBinaryMatch,
  simulateProposedDirectReferralIncome,
  simulateProposedThreeXCap,
} from "./referral-rule-simulation";

describe("hypothetical referral and investment rule scenarios", () => {
  it("calculates the proposed 5% direct-referral example without rounding", () => {
    const result = simulateProposedDirectReferralIncome({
      assumedEligibleDepositBaseUnits: 100_000_000n,
    });

    expect(result.proposedRateBasisPoints).toBe(500n);
    expect(result.exactBaseUnits).toBe(5_000_000n);
    expect(result.denominator).toBe(10_000n);
  });

  it("matches the weaker synthetic leg 1:1 and excludes the direct sponsor", () => {
    const result = simulateProposedBinaryMatch({
      directSponsorId: "sponsor",
      month: "2026-01",
      syntheticVolumes: [
        { memberId: "sponsor", month: "2026-01", leg: "LEFT", amountBaseUnits: 900n },
        { memberId: "left", month: "2026-01", leg: "LEFT", amountBaseUnits: 20n },
        { memberId: "right", month: "2026-01", leg: "RIGHT", amountBaseUnits: 30n },
        { memberId: "old-month", month: "2025-12", leg: "LEFT", amountBaseUnits: 800n },
      ],
    });

    expect(result.month).toBe("2026-01");
    expect(result.leftVolumeBaseUnits).toBe(20n);
    expect(result.rightVolumeBaseUnits).toBe(30n);
    expect(result.weakerLeg).toBe("LEFT");
    expect(result.hypotheticalMatchBaseUnits).toBe(20n);
    expect(result.excludedDirectSponsorVolumeBaseUnits).toBe(900n);
  });

  it("requires a valid month for the hypothetical monthly matching example", () => {
    expect(() =>
      simulateProposedBinaryMatch({
        directSponsorId: "sponsor",
        month: "January",
        syntheticVolumes: [],
      }),
    ).toThrow("month must use YYYY-MM format");
  });

  it("shows proposed 3x arithmetic but leaves re-top-up unspecified", () => {
    const result = simulateProposedThreeXCap({
      selfInvestmentBaseUnits: 100n,
      hypotheticalTrackedAmountBaseUnits: 250n,
    });

    expect(result.proposedCapBaseUnits).toBe(300n);
    expect(result.hypotheticalArithmeticHeadroomBaseUnits).toBe(50n);
    expect(result.retopUpStatus).toBe("UNSPECIFIED");
  });

  it("rejects negative synthetic inputs and produces fixed, non-user scenarios", () => {
    expect(() =>
      simulateProposedDirectReferralIncome({
        assumedEligibleDepositBaseUnits: -1n,
      }),
    ).toThrow("deposit amount cannot be negative");
    expect(buildSyntheticRuleScenarios().directReferral.exactBaseUnits).toBe(
      5_000_000n,
    );
  });
});
