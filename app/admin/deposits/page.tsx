import {
  reviewExceptionalDepositAction,
  runSimulatedVerificationAction,
} from "@app/admin/deposit-actions";
import { formatBaseUnits } from "@/lib/money";
import { requireFinancialAdmin } from "@/lib/access";
import { CursorPagination } from "@app/ui/cursor-pagination";
import {
  getAdminDepositRequests,
  isSimulatedDepositWorkflowAvailable,
} from "@/server/deposit-workflow";

export const dynamic = "force-dynamic";

type AdminDepositsPageProps = {
  searchParams: Promise<{
    notice?: string; error?: string;
    cursor?: string; direction?: string;
  }>;
};

const notices: Record<string, string> = {
  "simulation-recorded": "Authenticated synthetic event accepted and balanced simulation ledger transaction recorded.",
  "already-recorded": "This request already has a verified simulation ledger event.",
  "review-recorded": "Exceptional-case decision and immutable audit history recorded.",
  "simulation-duplicate": "Duplicate simulation event was handled idempotently; no second ledger event was created.",
  "simulation-conflict": "Conflicting event data was rejected and routed to exceptional review.",
  "simulation-rejected": "Synthetic event was rejected and routed to exceptional review.",
};

const errors: Record<string, string> = {
  "invalid-request": "The deposit request reference was invalid.",
  "simulation-disabled": "The development-only simulator is unavailable in this runtime.",
  "request-not-pending": "Only requested or pending requests can be simulated.",
  "invalid-review": "Choose a permitted review outcome and provide a reason of at least 10 characters.",
  "request-not-reviewable": "That request is not in the exceptional review state.",
};

const statusLabels: Record<string, string> = {
  REQUESTED: "Requested",
  PENDING_VERIFICATION: "Pending simulation verification",
  UNDER_REVIEW: "Under review",
  VERIFIED: "Verified (simulation only)",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

export default async function AdminDepositsPage({
  searchParams,
}: AdminDepositsPageProps) {
  await requireFinancialAdmin();
  const [params, simulationAvailable] = await Promise.all([
    searchParams,
    Promise.resolve(isSimulatedDepositWorkflowAvailable()),
  ]);
  const direction = params.direction === "previous" ? "previous" : "next";
  const requestsPage = await getAdminDepositRequests(params.cursor, direction);
  const requests = requestsPage.items;
  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Administration · simulation only</span>
          <h1>Deposit verification workflow</h1>
          <p>
            This page runs only synthetic provider events. It cannot verify
            blockchain transactions, confirm real deposits, or initiate transfers.
          </p>
        </div>
      </div>
      {params.notice && (
        <p aria-live="polite" className="notice notice-success">
          {notices[params.notice] ?? "The synthetic event was handled."}
        </p>
      )}
      {params.error && (
        <p aria-live="polite" className="notice notice-error">
          {errors[params.error] ?? "The requested operation could not be completed."}
        </p>
      )}
      <div className="portal-panel">
        <p><strong>Simulator available:</strong> {simulationAvailable ? "Yes · local development only" : "No"}</p>
        <p><strong>Real network:</strong> Not configured</p>
        <p><strong>Real token contract:</strong> Not configured</p>
        <p className="muted-note">
          Simulator activation requires `NODE_ENV=development`, an explicit
          `USOTA_SIMULATED_DEPOSITS_ENABLED=true` opt-in, and a private
          development HMAC key. Production runtime always rejects this provider.
        </p>
      </div>

      <section aria-labelledby="deposit-queue-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="deposit-queue-title">Deposit requests and event history</h2>
        </div>
        {requests.length === 0 ? (
          <div className="empty-state">
            <strong>No simulation requests</strong>
            <span>Member-created synthetic requests appear here for review.</span>
          </div>
        ) : (
          requests.map((request) => (
            <article className="portal-panel deposit-request-card" key={request.id}>
              <div className="portal-section-heading">
                <div>
                  <h3>{request.userName} · {formatBaseUnits(request.amountBaseUnits, request.simulationDecimals)} {request.assetCode}</h3>
                  <p className="muted-note">{request.email} · {request.createdAt.toLocaleString()}</p>
                </div>
                <span className="state-pill">{statusLabels[request.status]}</span>
              </div>
              <p>
                <strong>Mode:</strong> SIMULATION ONLY · <strong>Live network:</strong> Not selected ·{" "}
                <strong>Live token:</strong> Not configured
              </p>
              {request.ledgerTransactionId && (
                <p>
                  Ledger status: <strong>Recorded as synthetic</strong> ·{" "}
                  <span className="mono-cell">{request.ledgerTransactionId}</span>
                </p>
              )}
              {(request.status === "REQUESTED" ||
                request.status === "PENDING_VERIFICATION") && (
                <form action={runSimulatedVerificationAction} className="inline-action">
                  <input name="requestId" type="hidden" value={request.id} />
                  {params.cursor && <input name="cursor" type="hidden" value={params.cursor} />}
                  <input name="direction" type="hidden" value={direction} />
                  <button
                    className="button button-outline"
                    disabled={!simulationAvailable}
                    type="submit"
                  >
                    Run synthetic verification
                  </button>
                </form>
              )}
              {request.status === "UNDER_REVIEW" && (
                <form action={reviewExceptionalDepositAction} className="portal-form">
                  <input name="requestId" type="hidden" value={request.id} />
                  {params.cursor && <input name="cursor" type="hidden" value={params.cursor} />}
                  <input name="direction" type="hidden" value={direction} />
                  <label>
                    Review decision
                    <select name="status" required>
                      <option value="REJECTED">Reject request</option>
                      <option value="PENDING_VERIFICATION">Return to simulation queue</option>
                    </select>
                  </label>
                  <label>
                    Required reason (minimum 10 characters)
                    <input maxLength={500} minLength={10} name="reason" required />
                  </label>
                  <button className="small-button" type="submit">Record review</button>
                </form>
              )}

              <h4>Verification events</h4>
              {request.verificationEvents.length === 0 ? (
                <p className="muted-note">No provider events have been received.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>Time / event ID</th><th>Result</th><th>Authenticity</th><th>Amount / token</th><th>Network / synthetic hash</th><th>Reason</th></tr>
                    </thead>
                    <tbody>
                      {request.verificationEvents.map((event) => (
                        <tr key={event.id}>
                          <td>{event.createdAt.toLocaleString()}<br /><span className="mono-cell">{event.providerEventId}</span></td>
                          <td><span className="state-pill">{event.result}</span></td>
                          <td>{event.signatureVerified ? "Simulator signature valid" : "Signature rejected"}</td>
                          <td>{formatBaseUnits(event.amountBaseUnits, event.tokenDecimals)} {event.assetCode}<br /><span className="mono-cell">{event.tokenContract}</span></td>
                          <td className="mono-cell">{event.network}<br />{event.transactionHash}</td>
                          <td>{event.resultReason ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <h4>Immutable request and admin history</h4>
              {request.events.length === 0 ? (
                <p className="muted-note">No state-history events.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>Time</th><th>Event</th><th>Status transition</th><th>Actor / reason</th></tr>
                    </thead>
                    <tbody>
                      {request.events.map((event) => (
                        <tr key={event.id}>
                          <td>{event.createdAt.toLocaleString()}</td>
                          <td>{event.eventType}</td>
                          <td>{event.fromStatus ?? "—"} → {event.toStatus ?? "—"}</td>
                          <td>{event.actorUserId ?? "System"}<br />{event.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          ))
        )}
        <CursorPagination
          path="/admin/deposits"
          cursor={params.cursor}
          direction={direction}
          previousCursor={requestsPage.previousCursor}
          nextCursor={requestsPage.nextCursor}
          title="Deposit request review"
        />
      </section>
    </main>
  );
}
