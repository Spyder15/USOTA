import Link from "next/link";

export default function ForbiddenPage() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <span className="section-kicker">Access restricted</span>
        <h1>That area is restricted.</h1>
        <p className="auth-intro">
          Your account does not have permission to access this page.
        </p>
        <Link className="button button-primary" href="/dashboard">
          Return to dashboard
        </Link>
      </section>
    </main>
  );
}
