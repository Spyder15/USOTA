import Link from "next/link";
import { AuthForm } from "@app/ui/auth-form";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const { ref } = await searchParams;
  const initialReferralCode = typeof ref === "string" ? ref.slice(0, 64) : "";

  return (
    <main className="auth-page">
      <section aria-labelledby="register-title" className="auth-card">
        <Link className="brand auth-brand" href="/">
          <span className="brand-mark">U</span>
          <span>USOTA</span>
        </Link>
        <span className="section-kicker">Account setup</span>
        <h1 id="register-title">Create your account.</h1>
        <p className="auth-intro">
          Registration creates a platform account only. It does not enroll you
          in a funding phase or accept a contribution.
        </p>
        <AuthForm initialReferralCode={initialReferralCode} mode="register" />
        <p className="auth-switch">
          Already registered? <Link href="/login">Sign in</Link>
        </p>
      </section>
    </main>
  );
}
