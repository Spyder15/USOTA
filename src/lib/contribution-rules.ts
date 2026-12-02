export function isEligibleCrowdfundingContribution(input: {
  amountBaseUnits: string;
  tokenDecimals: number;
  assetCode: string;
}) {
  if (
    input.assetCode !== "USDT" ||
    !Number.isInteger(input.tokenDecimals) ||
    input.tokenDecimals < 0 ||
    input.tokenDecimals > 36 ||
    !/^[1-9]\d{0,77}$/.test(input.amountBaseUnits)
  ) return false;
  const amount = BigInt(input.amountBaseUnits);
  const unit = 10n ** BigInt(input.tokenDecimals);
  return amount >= 500n * unit && amount <= 5000n * unit;
}

export function crowdfundingCapBases(contributions: readonly {
  phase: string;
  principalBaseUnits: string;
  assetCode: string;
  tokenDecimals: number;
  network: string;
  tokenContract: string;
}[]) {
  const grouped = new Map<string, {
    assetCode: string;
    tokenDecimals: number;
    network: string;
    tokenContract: string;
    selfInvestmentBaseUnits: bigint;
    capBaseUnits: bigint;
  }>();
  for (const contribution of contributions) {
    if (contribution.phase !== "CROWDFUNDING" || !isEligibleCrowdfundingContribution({
      amountBaseUnits: contribution.principalBaseUnits,
      tokenDecimals: contribution.tokenDecimals,
      assetCode: contribution.assetCode,
    })) continue;
    const key = JSON.stringify([contribution.assetCode, contribution.tokenDecimals, contribution.network, contribution.tokenContract]);
    const total = grouped.get(key) ?? {
      assetCode: contribution.assetCode,
      tokenDecimals: contribution.tokenDecimals,
      network: contribution.network,
      tokenContract: contribution.tokenContract,
      selfInvestmentBaseUnits: 0n,
      capBaseUnits: 0n,
    };
    total.selfInvestmentBaseUnits += BigInt(contribution.principalBaseUnits);
    total.capBaseUnits = total.selfInvestmentBaseUnits * 3n;
    grouped.set(key, total);
  }
  return [...grouped.values()];
}
