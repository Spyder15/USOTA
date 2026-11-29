import { notFound } from "next/navigation";
import { addClientRequestMessageAction, cancelClientRequestAction } from "@app/client/actions";
import { requireUser } from "@/lib/access";
import { getClientServiceRequest } from "@/server/service-requests";

export const dynamic = "force-dynamic";

const eventLabels: Record<string, string> = {
  REQUEST_SUBMITTED: "Request submitted",
  CLIENT_MESSAGE: "Your message",
  STATUS_UPDATED: "Status updated",
  OUTCOME_RECORDED: "Operator update",
};

export default async function ClientRequestDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; message?: string; created?: string; cancelled?: string }>;
}) {
  const session = await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const result = await getClientServiceRequest(session.user.id, id);
  if (!result) notFound();
  const { request, history } = result;
  const canCancel = ["SUBMITTED", "AWAITING_CLIENT_INFORMATION"].includes(request.status);
  const canMessage = !["COMPLETED", "CANCELLED"].includes(request.status);

  return (
    <main className="portal-main portal-main-narrow">
      <div className="portal-page-heading">
        <div><span className="section-kicker">Request {request.reference}</span><h1>{request.subject}</h1><p>{request.serviceType.replaceAll("_", " ")} · Created {request.createdAt.toLocaleDateString()}</p></div>
        <span className={`status-badge status-${request.status.toLowerCase()}`}>{request.status.replaceAll("_", " ")}</span>
      </div>
      {query.created && <p aria-live="polite" className="notice notice-success">Your enquiry was received. This is not a booking confirmation.</p>}
      {query.message && <p aria-live="polite" className="notice notice-success">Your message was added to the request.</p>}
      {query.cancelled && <p aria-live="polite" className="notice notice-success">The request was cancelled.</p>}
      {query.error && <p aria-live="polite" className="notice notice-error">This request can no longer be cancelled.</p>}

      <section aria-labelledby="request-overview-title" className="portal-card">
        <div className="card-heading"><div><span className="section-kicker">Enquiry details</span><h2 id="request-overview-title">Request overview</h2></div></div>
        {request.tripDetails?.legs?.length ? (
          <div className="itinerary-list">
            {request.tripDetails.legs.map((leg, index) => (
              <div className="itinerary-leg" key={`${leg.origin}-${index}`}>
                <span>Flight {index + 1}</span><strong>{leg.origin} <i aria-hidden="true">→</i> {leg.destination}</strong><time>{leg.date}</time>
              </div>
            ))}
            <p className="muted-note">{request.tripDetails.passengers} passenger(s) · {request.tripDetails.cabinClass?.replaceAll("_", " ")}</p>
          </div>
        ) : null}
        <p>{request.clientSummary ?? "No operator update yet."}</p>
        <p className="small-disclaimer">Request reference only. No airline inventory, booking, PNR or ticket has been issued.</p>
      </section>

      <section aria-labelledby="history-title" className="portal-section">
        <div className="portal-section-heading"><div><span className="section-kicker">Client-visible history</span><h2 id="history-title">Messages and updates</h2></div></div>
        {history.length === 0 ? <div className="empty-state"><strong>No updates yet</strong><span>Updates from the service team will appear here.</span></div> : (
          <ol className="timeline">
            {[...history].reverse().map((event) => (
              <li className="timeline-item" key={event.id}>
                <span className="timeline-dot" />
                <div><div className="timeline-heading"><strong>{eventLabels[event.eventType] ?? "Request update"}</strong><time>{event.createdAt.toLocaleString()}</time></div>
                  {event.fromStatus && event.toStatus && <span className="muted-note">{event.fromStatus.replaceAll("_", " ")} → {event.toStatus.replaceAll("_", " ")}</span>}
                  <p>{event.message}</p><small>{event.actorName ?? "First Flight Fare team"}</small>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {canMessage && (
        <section aria-labelledby="message-title" className="portal-card">
          <div className="card-heading"><div><span className="section-kicker">Keep us informed</span><h2 id="message-title">Add information</h2></div></div>
          <form action={addClientRequestMessageAction} className="portal-form">
            <input name="requestId" type="hidden" value={request.id} />
            <label>Message<textarea maxLength={4000} minLength={10} name="message" required rows={4} /></label>
            <button className="button button-dark" type="submit">Add to request</button>
          </form>
        </section>
      )}
      {canCancel && (
        <form action={cancelClientRequestAction} className="cancel-request-form">
          <input name="requestId" type="hidden" value={request.id} />
          <button className="text-button text-button-danger" type="submit">Cancel this enquiry</button>
        </form>
      )}
    </main>
  );
}
