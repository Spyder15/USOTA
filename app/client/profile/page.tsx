import { updateClientProfileAction } from "@app/client/actions";
import { requireUser } from "@/lib/access";
import { getClientProfile } from "@/server/service-requests";

export const dynamic = "force-dynamic";

export default async function ClientProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ updated?: string; error?: string }>;
}) {
  const [session, query] = await Promise.all([requireUser(), searchParams]);
  const profile = await getClientProfile(session.user.id);
  if (!profile) {
    return <main className="portal-main"><div className="empty-state"><strong>Profile unavailable</strong><span>We could not load your profile. Please sign in again.</span></div></main>;
  }

  return (
    <main className="portal-main portal-main-narrow">
      <div className="portal-page-heading"><div><span className="section-kicker">Client account</span><h1>Your profile</h1><p>Update the contact details used for your account. Changes are recorded in the account audit history.</p></div></div>
      {query.updated && <p aria-live="polite" className="notice notice-success">Profile updated.</p>}
      {query.error && <p aria-live="polite" className="notice notice-error">Enter a name and a valid international phone number.</p>}
      <section className="portal-card">
        <form action={updateClientProfileAction} className="portal-form">
          <label>Full name<input autoComplete="name" defaultValue={profile.name} maxLength={120} minLength={2} name="name" required /></label>
          <label>Email address<input disabled value={profile.email} /></label>
          <label>Contact number<input autoComplete="tel" defaultValue={profile.phone} maxLength={16} name="phone" pattern="^\+[1-9][0-9]{6,14}$" required type="tel" /><span className="field-note">Use international format, including + and country code. Stored encrypted.</span></label>
          <label>Account status<input disabled value={profile.accountStatus} /></label>
          <button className="button button-accent" type="submit">Save profile</button>
        </form>
      </section>
    </main>
  );
}
