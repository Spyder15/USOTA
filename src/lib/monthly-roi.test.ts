import { describe, expect, it } from "vitest";
import { monthlyPeriodBounds, parseMonthlyRoiValue } from "./monthly-roi";

describe("monthly ROI inputs", () => {
  it("preserves signed values and fractional precision without floating point", () => {
    expect(parseMonthlyRoiValue("-1.000000000000000000000000000000000001")).toBe((-(10n ** 36n + 1n)).toString());
    expect(parseMonthlyRoiValue("0")).toBe("0");
    expect(parseMonthlyRoiValue("150.25")).toBe((15025n * 10n ** 34n).toString());
  });
  it.each(["", "1e2", "+2", "1.1234567890123456789012345678901234567", "01", ".5"])("rejects malformed value %s", (value) => {
    expect(() => parseMonthlyRoiValue(value)).toThrow();
  });
  it("uses UTC month boundaries and rejects invalid periods", () => {
    expect(monthlyPeriodBounds("2024-02")).toEqual({
      start: new Date("2024-02-01T00:00:00.000Z"), end: new Date("2024-03-01T00:00:00.000Z"),
    });
    expect(() => monthlyPeriodBounds("2024-13")).toThrow();
    expect(() => monthlyPeriodBounds("0000-01")).toThrow();
  });
});
