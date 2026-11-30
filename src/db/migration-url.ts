export function requireSafeMigrationUrl(connectionString: string) {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("Migration DATABASE_URL must be a PostgreSQL URL.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) {
    throw new Error("Migration DATABASE_URL must be a PostgreSQL URL.");
  }
  if (url.searchParams.has("host")) {
    throw new Error("Migration DATABASE_URL must not override its hostname.");
  }
  const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
  if (!local && (
    process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0" ||
    url.searchParams.getAll("sslmode").length !== 1 ||
    url.searchParams.get("sslmode") !== "verify-full" ||
    url.searchParams.has("ssl")
  )) {
    throw new Error("Remote migrations require sslmode=verify-full and TLS certificate verification.");
  }
  return connectionString;
}
