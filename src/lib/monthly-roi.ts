export const MONTHLY_ROI_DECIMALS = 36;

export function parseMonthlyRoiValue(value: string) {
  const match = /^(-?)(0|[1-9]\d{0,41})(?:\.(\d{1,36}))?$/.exec(value.trim());
  if (!match) throw new RangeError("Enter a signed decimal with up to 36 fractional digits.");
  const units = BigInt(match[2]) * 10n ** 36n + BigInt((match[3] ?? "").padEnd(36, "0"));
  return (match[1] === "-" ? -units : units).toString();
}

export function monthlyPeriodBounds(period: string) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(period)) throw new RangeError("Use a valid YYYY-MM reporting period.");
  const [year, month] = period.split("-").map(Number);
  return { start: new Date(Date.UTC(year, month - 1, 1)), end: new Date(Date.UTC(year, month, 1)) };
}
