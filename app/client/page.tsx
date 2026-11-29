import Link from "next/link";
import { requireUser } from "@/lib/access";
import { getClientServiceRequests } from "@/server/service-requests";

export const dynamic = "force-dynamic";

export default async function ClientHome() {
  const session = await requireUser();
  const requests = await getClientServiceRequests(session.user.id);
  const openCount = requests.filter(
    (request) => !["COMPLETED", "CANCELLED"].includes(request.status),
  ).length;

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Client portal</span>
          <h1>Welcome, {session.user.name.split(" ")[0]}.</h1>
          <p>Track travel enquiries and messages in one place.</p>
        </div>
        <Link className="button button-accent" href="/client/requests/new">
          New travel enquiry <span aria-hidden="true">→</span>
        </Link>
      </div>

      <section aria-label="Request summary" className="portal-summary-grid">
        <article className="portal-summary-card">
          <span>All requests</span><strong>{requests.length}</strong>
        </article>
        <article className="portal-summary-card">
          <span>Open requests</span><strong>{openCount}</strong>
        </article>
        <article className="portal-summary-card summary-card-note">
          <span>Booking status</span><strong>Enquiry only</strong>
          <small>No booking or ticketing integration is connected.</small>
        </article>
      </section>

      <section aria-labelledby="recent-requests-title" className="portal-section">
        <div className="portal-section-heading">
          <div><span className="section-kicker">Your activity</span><h2 id="recent-requests-title">Recent requests</h2></div>
          <Link className="text-link" href="/client/requests">View all <span aria-hidden="true">→</span></Link>
        </div>
        {requests.length === 0 ? (
          <div className="empty-state">
            <span aria-hidden="true" className="empty-state-icon">↗</span>
            <strong>No service requests yet</strong>
            <span>Start with your route or describe the travel support you need.</span>
            <Link className="button button-accent button-small" href="/client/requests/new">Create a request</Link>
          </div>
        ) : (
          <div className="request-list">
            {requests.slice(0, 5).map((request) => (
              <Link className="request-list-item" href={`/client/requests/${request.id}`} key={request.id}>
                <span className="request-list-icon" aria-hidden="true">✈</span>
                <span className="request-list-copy">
                  <strong>{request.subject}</strong>
                  <small>{request.reference} · {request.serviceType.replaceAll("_", " ")}</small>
                </span>
                <span className={`status-badge status-${request.status.toLowerCase()}`}>
                  {request.status.replaceAll("_", " ")}
                </span>
                <span className="request-list-date">{request.updatedAt.toLocaleDateString()}</span>
                <span aria-hidden="true" className="request-list-arrow">→</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
