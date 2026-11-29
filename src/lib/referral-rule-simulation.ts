export const PROPOSED_DIRECT_REFERRAL_BASIS_POINTS = 500n;
export const PROPOSED_RATE_DENOMINATOR = 10_000n;

export type HypotheticalIncomeEstimate = {
  assumedEligibleDepositBaseUnits: bigint;
  proposedRateBasisPoints: bigint;
  numeratorBaseUnits: bigint;
  denominator: bigint;
  exactBaseUnits: bigint | null;
};

export function simulateProposedDirectReferralIncome(input: {
  assumedEligibleDepositBaseUnits: bigint;
}): HypotheticalIncomeEstimate {
  assertNonNegative(input.assumedEligibleDepositBaseUnits, "deposit amount");
  const numeratorBaseUnits =
    input.assumedEligibleDepositBaseUnits *
    PROPOSED_DIRECT_REFERRAL_BASIS_POINTS;

  return {
    assumedEligibleDepositBaseUnits: input.assumedEligibleDepositBaseUnits,
    proposedRateBasisPoints: PROPOSED_DIRECT_REFERRAL_BASIS_POINTS,
    numeratorBaseUnits,
    denominator: PROPOSED_RATE_DENOMINATOR,
    exactBaseUnits:
      numeratorBaseUnits % PROPOSED_RATE_DENOMINATOR === 0n
        ? numeratorBaseUnits / PROPOSED_RATE_DENOMINATOR
        : null,
  };
}

export type SyntheticRoiVolume = {
  memberId: string;
  month: string;
  leg: "LEFT" | "RIGHT";
  amountBaseUnits: bigint;
};

export function simulateProposedBinaryMatch(input: {
  directSponsorId: string;
  month: string;
  syntheticVolumes: readonly SyntheticRoiVolume[];
}) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month)) {
    throw new RangeError("month must use YYYY-MM format.");
  }
  let leftVolumeBaseUnits = 0n;
  let rightVolumeBaseUnits = 0n;
  let excludedDirectSponsorVolumeBaseUnits = 0n;

  for (const volume of input.syntheticVolumes) {
    assertNonNegative(volume.amountBaseUnits, "ROI volume");
    if (volume.month !== input.month) {
      continue;
    }
    if (volume.memberId === input.directSponsorId) {
      excludedDirectSponsorVolumeBaseUnits += volume.amountBaseUnits;
      continue;
    }

    if (volume.leg === "LEFT") {
      leftVolumeBaseUnits += volume.amountBaseUnits;
    } else {
      rightVolumeBaseUnits += volume.amountBaseUnits;
    }
  }

  const hypotheticalMatchBaseUnits =
    leftVolumeBaseUnits < rightVolumeBaseUnits
      ? leftVolumeBaseUnits
      : rightVolumeBaseUnits;

  return {
    month: input.month,
    leftVolumeBaseUnits,
    rightVolumeBaseUnits,
    weakerLeg: leftVolumeBaseUnits <= rightVolumeBaseUnits ? "LEFT" : "RIGHT",
    hypotheticalMatchBaseUnits,
    excludedDirectSponsorVolumeBaseUnits,
  } as const;
}

export function simulateProposedThreeXCap(input: {
  selfInvestmentBaseUnits: bigint;
  hypotheticalTrackedAmountBaseUnits: bigint;
}) {
  assertNonNegative(input.selfInvestmentBaseUnits, "self-investment amount");
  assertNonNegative(
    input.hypotheticalTrackedAmountBaseUnits,
    "tracked hypothetical amount",
  );
  const proposedCapBaseUnits = input.selfInvestmentBaseUnits * 3n;

  return {
    selfInvestmentBaseUnits: input.selfInvestmentBaseUnits,
    hypotheticalTrackedAmountBaseUnits: input.hypotheticalTrackedAmountBaseUnits,
    proposedCapBaseUnits,
    hypotheticalArithmeticHeadroomBaseUnits:
      proposedCapBaseUnits > input.hypotheticalTrackedAmountBaseUnits
        ? proposedCapBaseUnits - input.hypotheticalTrackedAmountBaseUnits
        : 0n,
    retopUpStatus: "UNSPECIFIED" as const,
  };
}

export function buildSyntheticRuleScenarios() {
  const directReferral = simulateProposedDirectReferralIncome({
    assumedEligibleDepositBaseUnits: 100_000_000n,
  });
  const binaryMatch = simulateProposedBinaryMatch({
    directSponsorId: "SYNTHETIC_DIRECT_SPONSOR",
    month: "2026-01",
    syntheticVolumes: [
      {
        memberId: "SYNTHETIC_DIRECT_SPONSOR",
        month: "2026-01",
        leg: "LEFT",
        amountBaseUnits: 999_000_000n,
      },
      {
        memberId: "SYNTHETIC_LEFT_MEMBER",
        month: "2026-01",
        leg: "LEFT",
        amountBaseUnits: 20_000_000n,
      },
      {
        memberId: "SYNTHETIC_RIGHT_MEMBER",
        month: "2026-01",
        leg: "RIGHT",
        amountBaseUnits: 30_000_000n,
      },
      {
        memberId: "SYNTHETIC_OLD_MONTH_MEMBER",
        month: "2025-12",
        leg: "LEFT",
        amountBaseUnits: 800_000_000n,
      },
    ],
  });
  const cap = simulateProposedThreeXCap({
    selfInvestmentBaseUnits: 100_000_000n,
    hypotheticalTrackedAmountBaseUnits: 250_000_000n,
  });

  return { directReferral, binaryMatch, cap };
}

function assertNonNegative(value: bigint, label: string) {
  if (value < 0n) {
    throw new RangeError(`${label} cannot be negative.`);
  }
}
