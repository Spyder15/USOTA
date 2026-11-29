import Link from "next/link";
import { notFound } from "next/navigation";
import { getOperationsClient } from "@/server/service-requests";

export const dynamic = "force-dynamic";

export default async function OperationsClientDetails({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await getOperationsClient(id);
  if (!data) notFound();

  return (
    <main className="portal-main">
      <div className="portal-page-heading"><div><span className="section-kicker">Client account</span><h1>{data.client.name}</h1><p>{data.client.email} · {data.client.accountStatus} · Joined {data.client.createdAt.toLocaleDateString()}</p></div><Link className="button button-outline" href="/operations/clients">Back to clients</Link></div>
      <section aria-labelledby="client-requests-title" className="portal-section">
        <div className="portal-section-heading"><div><span className="section-kicker">Service history</span><h2 id="client-requests-title">Travel requests</h2></div></div>
        {data.requests.length === 0 ? <div className="empty-state"><strong>No service requests</strong><span>This account has not submitted a travel enquiry.</span></div> : (
          <div className="request-list">
            {data.requests.map((request) => (
              <Link className="request-list-item" href={`/operations/requests/${request.id}`} key={request.id}>
                <span className="request-list-icon" aria-hidden="true">✈</span>
                <span className="request-list-copy"><strong>{request.subject}</strong><small>{request.reference} · {request.serviceType.replaceAll("_", " ")}</small></span>
                <span className={`status-badge status-${request.status.toLowerCase()}`}>{request.status.replaceAll("_", " ")}</span>
                <span className="request-list-date">{request.updatedAt.toLocaleDateString()}</span>
              </Link>
            ))}
          </div>
        )}
      </section>
      <p className="small-disclaimer">Client contact details and request information are confidential. Do not copy data outside authorized operational use.</p>
    </main>
  );
}
