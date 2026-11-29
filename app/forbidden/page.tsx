import Link from "next/link";

export default function ForbiddenPage() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <span className="section-kicker">Access restricted</span>
        <h1>This workspace is restricted.</h1>
        <p className="auth-intro">
          Your account does not have permission to access operations tools.
        </p>
        <Link className="button button-dark" href="/client">
          Return to client portal
        </Link>
      </section>
    </main>
  );
}
