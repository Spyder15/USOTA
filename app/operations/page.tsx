import Link from "next/link";
import { requireOperationsUser } from "@/lib/access";
import { getOperationsOverview } from "@/server/service-requests";

export const dynamic = "force-dynamic";

export default async function OperationsHome() {
  const [session, overview] = await Promise.all([
    requireOperationsUser(),
    getOperationsOverview(),
  ]);
  const stats = [
    ["All requests", overview.total],
    ["Submitted", overview.submitted],
    ["In progress", overview.inProgress],
    ["Awaiting client", overview.awaitingClient],
    ["Completed", overview.completed],
  ] as const;

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div><span className="section-kicker">Travel operations</span><h1>Operations overview</h1><p>Welcome, {session.user.name}. Client records are restricted to authorized operations staff.</p></div>
        <Link className="button button-accent" href="/operations/requests">Open request queue <span aria-hidden="true">→</span></Link>
      </div>
      <section aria-label="Travel request summary" className="portal-summary-grid operations-stats">
        {stats.map(([label, value]) => <article className="portal-summary-card" key={label}><span>{label}</span><strong>{value}</strong></article>)}
      </section>
      <section className="operations-welcome portal-card">
        <div>
          <span className="section-kicker">Travel service workflow</span>
          <h2>Requests are enquiries, not bookings.</h2>
          <p>Review submitted travel needs, send client-visible progress updates, and keep internal notes separate from the client conversation.</p>
        </div>
        <Link className="button button-dark" href="/operations/requests">View travel requests</Link>
      </section>
    </main>
  );
}
