import { notFound } from "next/navigation";
import { addInternalNoteAction, updateServiceRequestAction } from "@app/operations/actions";
import { requireOperationsUser } from "@/lib/access";
import { getAllowedServiceRequestTransitions } from "@/lib/service-request";
import { getOperationsServiceRequest } from "@/server/service-requests";

export const dynamic = "force-dynamic";

const statusLabels: Record<string, string> = {
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  AWAITING_CLIENT_INFORMATION: "Awaiting client information",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export default async function OperationsRequestDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ updated?: string; note?: string; error?: string }>;
}) {
  const [{ id }, session, query] = await Promise.all([
    params,
    requireOperationsUser(),
    searchParams,
  ]);
  const data = await getOperationsServiceRequest(id);
  if (!data) notFound();

  const transitions = getAllowedServiceRequestTransitions(data.request.status);
  const isAdmin = session.user.role === "admin";
  const selectedAssignee =
    data.request.assignedToId ?? (isAdmin ? "" : session.user.id);
  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div><span className="section-kicker">Operations · {data.request.reference}</span><h1>{data.request.subject}</h1><p>{data.clientName} · {data.clientEmail} · {data.request.serviceType.replaceAll("_", " ")}</p></div>
        <span className={`status-badge status-${data.request.status.toLowerCase()}`}>{statusLabels[data.request.status]}</span>
      </div>
      {query.updated && <p aria-live="polite" className="notice notice-success">Request update saved and recorded in the audit history.</p>}
      {query.note && <p aria-live="polite" className="notice notice-success">Internal note saved to the restricted case history.</p>}
      {query.error && <p aria-live="polite" className="notice notice-error">Update blocked: check status transition, assignment permission and required outcome.</p>}

      <div className="operations-detail-grid">
        <div className="operations-detail-main">
          <section className="portal-card">
            <div className="card-heading"><div><span className="section-kicker">Client request</span><h2>Travel requirements</h2></div></div>
            {data.request.tripDetails?.legs?.length ? (
              <div className="itinerary-list">
                {data.request.tripDetails.legs.map((leg, index) => <div className="itinerary-leg" key={`${leg.origin}-${index}`}><span>Flight {index + 1}</span><strong>{leg.origin} <i aria-hidden="true">→</i> {leg.destination}</strong><time>{leg.date}</time></div>)}
                <p className="muted-note">{data.request.tripDetails.passengers} passenger(s) · {data.request.tripDetails.cabinClass?.replaceAll("_", " ")}</p>
              </div>
            ) : <p>No structured flight itinerary was submitted.</p>}
            <p><strong>Current client update:</strong><br />{data.request.clientSummary ?? "No update sent yet."}</p>
            <p className="small-disclaimer">Enquiry only. This record is not a booking, fare quote, PNR, ticket or payment record.</p>
          </section>

          <section className="portal-section">
            <div className="portal-section-heading"><div><span className="section-kicker">Case history</span><h2>Messages and audit trail</h2></div></div>
            <ol className="timeline">
              {[...data.history].reverse().map((event) => (
                <li className={`timeline-item${event.visibility === "INTERNAL" ? " timeline-internal" : ""}`} key={event.id}>
                  <span className="timeline-dot" />
                  <div><div className="timeline-heading"><strong>{event.eventType.replaceAll("_", " ")}</strong><span className={event.visibility === "INTERNAL" ? "visibility-label internal-label" : "visibility-label"}>{event.visibility === "INTERNAL" ? "Internal only" : "Client visible"}</span><time>{event.createdAt.toLocaleString()}</time></div>
                    {event.fromStatus && event.toStatus && <span className="muted-note">{event.fromStatus.replaceAll("_", " ")} → {event.toStatus.replaceAll("_", " ")}</span>}
                    <p>{event.message}</p><small>{event.actorName ?? "System"}</small>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <section aria-labelledby="audit-history-title" className="portal-card">
            <div className="card-heading"><div><span className="section-kicker">Restricted audit records</span><h2 id="audit-history-title">Administrative actions</h2></div></div>
            {data.auditHistory.length === 0 ? <p className="muted-note">No administrative actions have been recorded.</p> : (
              <ol className="audit-list">
                {data.auditHistory.map((event) => (
                  <li key={event.id}>
                    <div><strong>{event.action.replaceAll("_", " ")}</strong><time>{event.createdAt.toLocaleString()}</time></div>
                    <span>{event.actorName ?? "System"}</span>
                    {typeof event.metadata?.reason === "string" && <p>{event.metadata.reason}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="portal-card">
            <div className="card-heading"><div><span className="section-kicker">Restricted to operations</span><h2>Add internal note</h2></div></div>
            <form action={addInternalNoteAction} className="portal-form">
              <input name="requestId" type="hidden" value={data.request.id} />
              <label>Internal note<textarea maxLength={4000} minLength={10} name="message" required rows={3} /></label>
              <span className="field-note">Never enter payment credentials or unnecessary sensitive personal data.</span>
              <button className="button button-dark" type="submit">Save internal note</button>
            </form>
          </section>
        </div>

        <aside className="operations-detail-side">
          <section className="portal-card">
            <div className="card-heading"><div><span className="section-kicker">Case management</span><h2>Update request</h2></div></div>
            <form action={updateServiceRequestAction} className="portal-form">
              <input name="requestId" type="hidden" value={data.request.id} />
              <label>Status
                <select defaultValue={data.request.status} name="status">
                  <option value={data.request.status}>{statusLabels[data.request.status]}</option>
                  {transitions.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
                </select>
              </label>
              {isAdmin ? (
                <label>Assigned operator
                  <select defaultValue={data.request.assignedToId ?? ""} name="assignedToId">
                    <option value="">Unassigned</option>
                    {data.staff.map((member) => <option key={member.id} value={member.id}>{member.name} · {member.email}</option>)}
                  </select>
                </label>
              ) : (
                <>
                  <input name="assignedToId" type="hidden" value={selectedAssignee} />
                  <p className="field-note">Assignment changes require an administrator. You may self-assign unassigned requests.</p>
                </>
              )}
              <label>Client-visible update (minimum 10 characters)
                <textarea maxLength={4000} minLength={10} name="clientMessage" required rows={4} />
              </label>
              <label>Outcome summary (required when completing)
                <textarea maxLength={4000} name="outcome" rows={3} />
              </label>
              <button className="button button-accent" type="submit">Save case update</button>
            </form>
          </section>
          <section className="portal-card client-contact-card">
            <span className="section-kicker">Client account</span>
            <strong>{data.clientName}</strong>
            <span>{data.clientEmail}</span>
            <span className="muted-note">Submitted {data.request.createdAt.toLocaleString()}</span>
          </section>
        </aside>
      </div>
    </main>
  );
}
