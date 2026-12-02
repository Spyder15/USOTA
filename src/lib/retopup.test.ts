import { describe, expect, it } from "vitest";
import { parseRetopupAmount } from "./retopup";

describe("re-top-up request amounts", () => {
  it("preserves exact decimal precision", () => {
    expect(parseRetopupAmount("500")).toBe((500n * 10n ** 36n).toString());
    expect(parseRetopupAmount("5000.000")).toBe((5000n * 10n ** 36n).toString());
    expect(parseRetopupAmount("500.000000000000000000000000000000000001"))
      .toBe((500n * 10n ** 36n + 1n).toString());
  });
  it.each(["0", "0.0", "-500", "5e2", "500.1234567890123456789012345678901234567", ""])("rejects %s", (amount) => {
    expect(() => parseRetopupAmount(amount)).toThrow();
  });
});
