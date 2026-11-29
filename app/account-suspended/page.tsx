import Link from "next/link";
import { SignOutButton } from "@app/ui/sign-out-button";

export default function AccountSuspendedPage() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <span className="section-kicker">Account status</span>
        <h1>Access is paused.</h1>
        <p className="auth-intro">
          Your account is currently suspended. Contact First Flight Fare support for
          assistance.
        </p>
        <div className="suspended-actions">
          <SignOutButton />
          <Link className="text-link" href="/login">Sign in with another account</Link>
        </div>
      </section>
    </main>
  );
}
