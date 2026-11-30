const partLength = 39;
const maxLength = partLength * 2;

export function splitLedgerAmount(value: string) {
  if (!/^[0-9]+$/.test(value)) throw new Error("Ledger amount must be a non-negative integer.");
  const canonical = value.replace(/^0+(?=\d)/, "");
  if (canonical.length > maxLength) throw new Error("Ledger amount exceeds 78 digits.");
  const padded = canonical.padStart(maxLength, "0");
  return {
    high: padded.slice(0, partLength).replace(/^0+(?=\d)/, ""),
    low: padded.slice(partLength).replace(/^0+(?=\d)/, ""),
  };
}

export function joinLedgerAmount(high: string, low: string) {
  if (![high, low].every((part) => /^[0-9]{1,39}$/.test(part))) {
    throw new Error("Ledger amount parts must be non-negative integers of at most 39 digits.");
  }
  return `${high.padStart(partLength, "0")}${low.padStart(partLength, "0")}`.replace(/^0+(?=\d)/, "");
}
