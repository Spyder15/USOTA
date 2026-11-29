import Link from "next/link";
import { AuthForm } from "@app/ui/auth-form";
import { safeInternalPath } from "@/lib/redirect";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  const returnTo = safeInternalPath(
    typeof params.next === "string" ? params.next : undefined,
    "/client",
  );
  const registerLink = `/register?next=${encodeURIComponent(returnTo)}`;
  return (
    <main className="auth-page">
      <section aria-labelledby="login-title" className="auth-card">
        <Link className="brand auth-brand" href="/">
          <span className="brand-mark">F</span>
          <span className="brand-wordmark">First Flight <strong>Fare</strong></span>
        </Link>
        <span className="section-kicker">Client portal</span>
        <h1 id="login-title">Welcome back.</h1>
        <p className="auth-intro">
          Sign in to view your travel requests and service updates.
        </p>
        <AuthForm mode="login" returnTo={returnTo} />
        <p className="auth-switch">
          New to First Flight Fare? <Link href={registerLink}>Create an account</Link>
        </p>
      </section>
    </main>
  );
}
