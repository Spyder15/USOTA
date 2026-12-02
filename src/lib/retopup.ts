export const RETOPUP_DECIMALS = 36;

export function parseRetopupAmount(value: string) {
  const match = /^(0|[1-9]\d{0,41})(?:\.(\d{1,36}))?$/.exec(value.trim());
  if (!match) throw new RangeError("Enter a positive amount with up to 36 decimal places.");
  const amount = BigInt(match[1]) * 10n ** 36n + BigInt((match[2] ?? "").padEnd(36, "0"));
  const amountBaseUnits = amount.toString();
  if (amount === 0n) throw new RangeError("Enter a positive amount.");
  return amountBaseUnits;
}
