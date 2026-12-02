import { describe, expect, it } from "vitest";
import { cursorPageResult, encodeCursor, pageOffset, pageQuery, pageResult, parseCursor, parsePage } from "./pagination";

describe("pagination", () => {
  it("accepts bounded positive pages and falls back for malformed input", () => {
    expect(parsePage("2")).toBe(2);
    for (const value of ["0", "-1", "1.5", "2e3", "21474837", "", null]) {
      expect(parsePage(value)).toBe(1);
    }
    expect(pageOffset(2)).toBe(100);
    expect(() => pageOffset(0)).toThrow("Invalid page.");
    expect(pageQuery("recordsPage", "2")).toBe("&recordsPage=2");
    expect(pageQuery("recordsPage", "2&admin=true")).toBe("");
  });

  it("uses the extra row to indicate another page without displaying it", () => {
    const result = pageResult(Array.from({ length: 101 }, (_, index) => index));
    expect(result.items).toHaveLength(100);
    expect(result.hasNextPage).toBe(true);
    expect(pageResult([1]).hasNextPage).toBe(false);
  });

  it("round-trips validated keyset cursors and keeps page boundaries stable", () => {
    const boundary = { createdAt: new Date("2026-01-02T03:04:05.000Z"), id: "member/one" };
    expect(parseCursor(encodeCursor(boundary))).toEqual(boundary);
    expect(parseCursor("not-json")).toBeNull();
    expect(parseCursor(encodeURIComponent(JSON.stringify(["2026-01-02", "id"])))).toBeNull();
    const rows = Array.from({ length: 101 }, (_, index) => ({
      createdAt: new Date(1_800_000_000_000 - index), id: `row-${index}`,
    }));
    const first = cursorPageResult(rows, "next", false);
    expect(first.items).toHaveLength(100);
    expect(first.nextCursor).toBeTruthy();
    const previous = cursorPageResult(rows.slice(0, 100), "previous", true);
    expect(previous.items[0]?.id).toBe("row-99");
    expect(previous.nextCursor).toBeTruthy();
  });
});
