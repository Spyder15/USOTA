import Link from "next/link";

export function CursorPagination({ path, cursorName = "cursor", cursor, directionName = "direction", direction, previousCursor, nextCursor, query = {}, title }: {
  path: string;
  cursorName?: string;
  cursor?: string;
  directionName?: string;
  direction?: "next" | "previous";
  previousCursor: string | null;
  nextCursor: string | null;
  query?: Record<string, string>;
  title: string;
}) {
  function href(value: string, valueDirection: "next" | "previous") {
    const params = new URLSearchParams(query);
    params.set(cursorName, value);
    params.set(directionName, valueDirection);
    return `${path}?${params.toString()}`;
  }
  return (
    <nav aria-label={`${title} pages`} className="portal-actions">
      {previousCursor && <Link href={href(previousCursor, "previous")}>Newer records</Link>}
      {cursor && <span>Cursor page · {direction === "previous" ? "newer" : "older"}</span>}
      {nextCursor && <Link href={href(nextCursor, "next")}>Older records</Link>}
    </nav>
  );
}
