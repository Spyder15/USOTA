import { describe, expect, it } from "vitest";
import { joinLedgerAmount, splitLedgerAmount } from "./amount";

describe("lossless MySQL ledger amount parts", () => {
  it.each([
    ["0", "0", "0"],
    ["1", "0", "1"],
    ["9".repeat(39), "0", "9".repeat(39)],
    ["1" + "0".repeat(39), "1", "0"],
    ["9".repeat(78), "9".repeat(39), "9".repeat(39)],
  ])("round-trips %s", (amount, high, low) => {
    expect(splitLedgerAmount(amount)).toEqual({ high, low });
    expect(joinLedgerAmount(high, low)).toBe(amount);
  });

  it("normalizes leading zeroes without changing the amount", () => {
    expect(joinLedgerAmount("0001", "0002")).toBe("1" + "0".repeat(38) + "2");
    expect(splitLedgerAmount("00042")).toEqual({ high: "0", low: "42" });
  });

  it.each(["", "-1", "+1", "1.5", "1e2", "1".repeat(79)])("rejects invalid amount %s", (amount) => {
    expect(() => splitLedgerAmount(amount)).toThrow();
  });

  it.each([["-1", "0"], ["0", "1.2"], ["1".repeat(40), "0"], ["0", ""]])(
    "rejects invalid parts %s and %s",
    (high, low) => expect(() => joinLedgerAmount(high, low)).toThrow(),
  );
});
