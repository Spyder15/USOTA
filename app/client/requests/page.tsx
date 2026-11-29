import Link from "next/link";
import { requireUser } from "@/lib/access";
import { getClientServiceRequests } from "@/server/service-requests";

export const dynamic = "force-dynamic";

export default async function ClientRequestsPage() {
  const session = await requireUser();
  const requests = await getClientServiceRequests(session.user.id);

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div><span className="section-kicker">Client portal</span><h1>Your requests</h1><p>Only your own requests and client-visible updates are shown here.</p></div>
        <Link className="button button-accent" href="/client/requests/new">New enquiry</Link>
      </div>
      {requests.length === 0 ? (
        <div className="empty-state"><strong>No requests to show</strong><span>When you submit a service enquiry, its reference and status will appear here.</span></div>
      ) : (
        <div className="request-list">
          {requests.map((request) => (
            <Link className="request-list-item" href={`/client/requests/${request.id}`} key={request.id}>
              <span className="request-list-icon" aria-hidden="true">✈</span>
              <span className="request-list-copy"><strong>{request.subject}</strong><small>{request.reference} · {request.serviceType.replaceAll("_", " ")}</small></span>
              <span className={`status-badge status-${request.status.toLowerCase()}`}>{request.status.replaceAll("_", " ")}</span>
              <span className="request-list-date">{request.updatedAt.toLocaleDateString()}</span>
              <span aria-hidden="true" className="request-list-arrow">→</span>
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}
