import { describe, expect, it } from "vitest";
import { formatBaseUnits } from "./money";

describe("decimal-safe token formatting", () => {
  it("formats integer base units without floating-point conversion", () => {
    expect(formatBaseUnits("123456789012345678901", 6)).toBe(
      "123456789012345.678901",
    );
    expect(formatBaseUnits("1000000", 6)).toBe("1");
    expect(formatBaseUnits("42", 0)).toBe("42");
  });

  it("supports small and negative signed adjustments exactly", () => {
    expect(formatBaseUnits("1", 18)).toBe("0.000000000000000001");
    expect(formatBaseUnits("-150", 2)).toBe("-1.5");
  });

  it("rejects decimals outside the supported range", () => {
    expect(() => formatBaseUnits("1", -1)).toThrow(RangeError);
    expect(() => formatBaseUnits("1", 37)).toThrow(RangeError);
  });
});
