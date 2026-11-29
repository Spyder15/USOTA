import { redirect } from "next/navigation";
import { requireUser } from "@/lib/access";
import { isOperationsRole } from "@/lib/authorization";
import { MfaSetup } from "./setup-form";

export const dynamic = "force-dynamic";

export default async function MfaSetupPage() {
  const session = await requireUser();
  if (!isOperationsRole(session.user.role)) redirect("/forbidden");
  if (session.user.twoFactorEnabled) redirect("/mfa/verify");
  return (
    <main className="auth-page">
      <section className="auth-card">
        <h1>Set up staff authentication</h1>
        <p>Use an authenticator app and store the one-time recovery codes somewhere safe. If all codes are lost, recovery is unavailable until an identity-verification process is approved.</p>
        <MfaSetup />
      </section>
    </main>
  );
}
