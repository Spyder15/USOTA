import Link from "next/link";
import { getOperationsServiceRequests } from "@/server/service-requests";

export const dynamic = "force-dynamic";

export default async function OperationsRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const [requests, params] = await Promise.all([
    getOperationsServiceRequests(),
    searchParams,
  ]);
  const error = params.error;

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div><span className="section-kicker">Travel operations</span><h1>Travel request queue</h1><p>Each record is a service enquiry. No fare, booking or ticket exists unless a separately approved integration is added.</p></div>
      </div>
      {error && <p aria-live="polite" className="notice notice-error">The request update could not be completed. Review permissions, required details and status transitions.</p>}
      {requests.length === 0 ? (
        <div className="empty-state"><strong>Queue is clear</strong><span>New client travel enquiries will appear here.</span></div>
      ) : (
        <div className="table-wrap">
          <table className="operations-table">
            <thead><tr><th>Request</th><th>Client</th><th>Status</th><th>Assigned to</th><th>Updated</th><th /></tr></thead>
            <tbody>
              {requests.map((request) => (
                <tr key={request.id}>
                  <td><strong>{request.subject}</strong><br /><span className="muted-note">{request.reference} · {request.serviceType.replaceAll("_", " ")}</span></td>
                  <td>{request.clientName}<br /><span className="muted-note">{request.clientEmail}</span></td>
                  <td><span className={`status-badge status-${request.status.toLowerCase()}`}>{request.status.replaceAll("_", " ")}</span></td>
                  <td>{request.assignedToName ?? "Unassigned"}</td>
                  <td>{request.updatedAt.toLocaleDateString()}</td>
                  <td><Link className="small-button" href={`/operations/requests/${request.id}`}>Review</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {requests.length === 300 && <p className="muted-note">Showing the 300 most recently updated requests.</p>}
    </main>
  );
}
