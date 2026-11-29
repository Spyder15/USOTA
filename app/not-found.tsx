import Link from "next/link";

export default function NotFound() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <span className="section-kicker">Request unavailable</span>
        <h1>We can’t find that page.</h1>
        <p className="auth-intro">
          The page may have moved, or the request may not belong to this
          account.
        </p>
        <Link className="button button-dark" href="/client">Return to client portal</Link>
      </section>
    </main>
  );
}
