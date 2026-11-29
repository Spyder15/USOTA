import { redirect } from "next/navigation";
import { requireUser } from "@/lib/access";
import { isOperationsRole } from "@/lib/authorization";
import { MfaVerify } from "./verify-form";

export const dynamic = "force-dynamic";

export default async function MfaVerifyPage() {
  const session = await requireUser();
  if (!isOperationsRole(session.user.role)) redirect("/forbidden");
  if (!session.user.twoFactorEnabled) redirect("/mfa/setup");
  if (session.session.mfaVerified) redirect("/operations");
  return (
    <main className="auth-page">
      <section className="auth-card">
        <h1>Verify staff access</h1>
        <p>Enter an authenticator code or an unused recovery code to continue.</p>
        <MfaVerify />
      </section>
    </main>
  );
}
