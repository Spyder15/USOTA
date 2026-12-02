import Link from "next/link";
import { AuthForm } from "@app/ui/auth-form";
import { safeInternalPath } from "@/lib/redirect";
import { isFinancialPortalEnabled } from "@/lib/financial-portal";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; ref?: string | string[] }>;
}) {
  const params = await searchParams;
  const referralCode = isFinancialPortalEnabled() && typeof params.ref === "string"
    ? params.ref
    : undefined;
  const financialRegistration = Boolean(referralCode) ||
    (isFinancialPortalEnabled() && typeof params.next === "string" && params.next.startsWith("/dashboard"));
  const returnTo = safeInternalPath(
    typeof params.next === "string" ? params.next : undefined,
    financialRegistration ? "/dashboard" : "/client",
  );

  return (
    <main className="auth-page">
      <section aria-labelledby="register-title" className="auth-card">
        <Link className="brand auth-brand" href="/">
          <span className="brand-mark">F</span>
          <span className="brand-wordmark">First Flight <strong>Fare</strong></span>
        </Link>
        <span className="section-kicker">{financialRegistration ? "USOTA account" : "Client account"}</span>
        <h1 id="register-title">Create your account.</h1>
        <p className="auth-intro">
          {financialRegistration
            ? "Create an account to access USOTA. Registration does not confirm membership, KYC, or a contribution."
            : "Create an account to submit and track travel-service enquiries."}
        </p>
        <AuthForm
          mode="register"
          returnTo={returnTo}
          referralCode={referralCode}
        />
        <p className="auth-switch">
          Already registered? <Link href={`/login?next=${encodeURIComponent(returnTo)}`}>Sign in</Link>
        </p>
      </section>
    </main>
  );
}
