import Link from "next/link";

export function Pagination({ path, name, page, hasNextPage, label, title, pages = {}, query = {} }: {
  path: string;
  name: string;
  page: number;
  hasNextPage: boolean;
  label: string;
  title: string;
  pages?: Record<string, number>;
  query?: Record<string, string>;
}) {
  function href(next: number) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value) params.set(key, value);
    }
    for (const [key, value] of Object.entries({ ...pages, [name]: next })) {
      if (value > 1) params.set(key, String(value));
    }
    const queryString = params.toString();
    return queryString ? `${path}?${queryString}#${label}` : `${path}#${label}`;
  }
  return (
    <nav aria-label={`${title} pages`} className="portal-actions">
      {page > 1 && <Link href={href(page - 1)}>Previous page</Link>}
      <span>Page {page}</span>
      {hasNextPage && <Link href={href(page + 1)}>Next page</Link>}
    </nav>
  );
}
