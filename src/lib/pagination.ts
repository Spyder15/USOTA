export const PAGE_SIZE = 100;
const MAX_PAGE = 21474836;

export type Cursor = { createdAt: Date; id: string };
export type CursorDirection = "next" | "previous";

export function parsePage(value: unknown): number {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page <= MAX_PAGE ? page : 1;
}

export function pageOffset(page: number): number {
  if (!Number.isSafeInteger(page) || page < 1 || page > MAX_PAGE) throw new Error("Invalid page.");
  return (page - 1) * PAGE_SIZE;
}

export function pageResult<T>(rows: T[]) {
  return { items: rows.slice(0, PAGE_SIZE), hasNextPage: rows.length > PAGE_SIZE };
}

export function pageQuery(key: string, value: unknown): string {
  const page = parsePage(value);
  return page > 1 ? `&${key}=${page}` : "";
}

export function encodeCursor(cursor: Cursor): string {
  return JSON.stringify([cursor.createdAt.toISOString(), cursor.id]);
}

export function parseCursor(value: unknown): Cursor | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length !== 2 ||
        typeof parsed[0] !== "string" || typeof parsed[1] !== "string" ||
        parsed[1].length < 1 || parsed[1].length > 512) return null;
    const createdAt = new Date(parsed[0]);
    if (!Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== parsed[0]) return null;
    return { createdAt, id: parsed[1] };
  } catch {
    return null;
  }
}

export function cursorPageResult<T extends Cursor>(
  rows: T[],
  direction: CursorDirection,
  hasCursor: boolean,
) {
  const hasMore = rows.length > PAGE_SIZE;
  const visible = rows.slice(0, PAGE_SIZE);
  if (direction === "previous") visible.reverse();
  return {
    items: visible,
    nextCursor: (direction === "previous" || hasMore) && visible.at(-1)
      ? encodeCursor(visible.at(-1)!)
      : null,
    previousCursor: ((direction === "next" && hasCursor) || (direction === "previous" && hasMore)) && visible[0]
      ? encodeCursor(visible[0])
      : null,
  };
}
