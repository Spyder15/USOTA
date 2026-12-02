import {
  cancelDepositRequestAction,
  createDepositRequestAction,
} from "@app/dashboard/deposit-actions";
import { requireFinancialUser } from "@/lib/access";
import Link from "next/link";
import { formatBaseUnits } from "@/lib/money";
import { depositRecordStatusLabel } from "@/lib/deposit-records";
import { getMemberDepositRecords } from "@/server/deposit-records";
import { pageResult, parsePage } from "@/lib/pagination";
import { Pagination } from "@app/ui/pagination";
import { CursorPagination } from "@app/ui/cursor-pagination";
import {
  getMemberDepositRequests,
  isSimulatedDepositWorkflowAvailable,
} from "@/server/deposit-workflow";

export const dynamic = "force-dynamic";

type DepositPageProps = {
  searchParams: Promise<{
    notice?: string; error?: string; depositsPage?: string;
    requestsCursor?: string; requestsDirection?: string;
  }>;
};

const notices: Record<string, string> = {
  "request-created": "Simulation-only request created. No wallet address or payment instruction was issued.",
  "request-cancelled": "Deposit request cancelled and recorded in its history.",
};

const errors: Record<string, string> = {
  "invalid-amount": "Enter a positive amount with no more than six decimal places.",
  "simulation-disabled": "Simulation requests are unavailable in this runtime. Real deposits are not enabled.",
  "invalid-request": "The request reference was invalid.",
  "request-not-found": "That request was not found for your account.",
  "not-cancellable": "Only unverified requests can be cancelled.",
};

const statusLabel: Record<string, string> = {
  REQUESTED: "Requested",
  PENDING_VERIFICATION: "Pending simulation verification",
  UNDER_REVIEW: "Under review",
  VERIFIED: "Verified (simulation only)",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

export default async function MemberDepositsPage({
  searchParams,
}: DepositPageProps) {
  const [session, params] = await Promise.all([requireFinancialUser(), searchParams]);
  const page = parsePage(params.depositsPage);
  const requestsDirection = params.requestsDirection === "previous" ? "previous" : "next";
  const [requestPage, simulationAvailable, recordRows] = await Promise.all([
    getMemberDepositRequests(session.user.id, params.requestsCursor, requestsDirection),
    Promise.resolve(isSimulatedDepositWorkflowAvailable()),
    getMemberDepositRecords(session.user.id, undefined, page),
  ]);
  const recordPage = pageResult(recordRows);
  const records = recordPage.items;
  const requests = requestPage.items;

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Member area</span>
          <h1>Deposit requests</h1>
          <p>
            Live contribution intake and deposit verification are unavailable.
            No payment address or instructions are provided.
          </p>
        </div>
      </div>
      {params.notice && (
        <p aria-live="polite" className="notice notice-success">
          {notices[params.notice] ?? "The request was recorded."}
        </p>
      )}
      {params.error && (
        <p aria-live="polite" className="notice notice-error">
          {errors[params.error] ?? "The request could not be completed."}
        </p>
      )}

      <section aria-labelledby="recorded-deposits-title" className="portal-section">
        <div className="portal-section-heading"><h2 id="recorded-deposits-title">Recorded deposit status</h2></div>
        <p>Submitted or reviewed records do not establish payment. Provider verification and real-money intake are unavailable.</p>
        {records.length === 0 ? <div className="empty-state"><strong>No deposit records on this page</strong><span>Requests for founding consideration and re-top-up interest do not create deposits.</span></div> :
          <div className="table-wrap"><table><thead><tr><th>Recorded (UTC)</th><th>Amount</th><th>Network / reference</th><th>Record status</th><th>Contribution ledger</th></tr></thead>
            <tbody>{records.map((record) => <tr key={record.id}>
              <td>{record.createdAt.toISOString()}</td>
              <td>{record.tokenDecimals === null ? "Token decimals unavailable" : `${formatBaseUnits(record.amountBaseUnits, record.tokenDecimals)} ${record.assetCode}`}</td>
              <td>{record.network ?? "Not configured"}<br /><span className="mono-cell">{record.transactionHash ?? "No reference"}</span></td>
              <td>{depositRecordStatusLabel(record.status)}</td>
              <td>{record.ledgerTransactionId ? `Posted · ${record.phase ?? "phase unavailable"}` : "Not posted"}</td>
            </tr>)}</tbody></table><p className="muted-note"><Link href="/dashboard/investments">View contribution history</Link>.</p></div>}
        <Pagination path="/dashboard/deposits" name="depositsPage" page={page} hasNextPage={recordPage.hasNextPage} label="recorded-deposits-title" title="Recorded deposits" />
      </section>

      <section aria-labelledby="create-deposit-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="create-deposit-title">Request a simulated deposit</h2>
        </div>
        <div className="portal-panel">
          <p><strong>Live network:</strong> Not selected</p>
          <p><strong>Live token contract:</strong> Not configured</p>
          <p><strong>Payment address:</strong> Not available</p>
          <p>
            <strong>Simulation amount unit:</strong> USDT-labelled test amount
            with six decimal places. It is not a real token quantity or balance.
          </p>
        </div>
        {!simulationAvailable && (
          <p className="pending-rule-note">
            The development simulator is unavailable. It requires an explicit
            local-development opt-in and cannot run in production.
          </p>
        )}
        <form action={createDepositRequestAction} className="portal-form">
          <label>
            Network
            <select disabled aria-label="Network not configured">
              <option>Not selected — awaiting owner approval</option>
            </select>
          </label>
          <label>
            Token information
            <select disabled aria-label="Token contract not configured">
              <option>USDT contract not configured</option>
            </select>
          </label>
          <label>
            Amount for simulation (USDT label only)
            <input
              disabled={!simulationAvailable}
              inputMode="decimal"
              maxLength={80}
              name="amount"
              placeholder="e.g. 125.50"
              required
              step="0.000001"
              type="number"
            />
          </label>
          <button
            className="button button-primary"
            disabled={!simulationAvailable}
            type="submit"
          >
            Create simulation request
          </button>
        </form>
      </section>

      <section aria-labelledby="deposit-status-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="deposit-status-title">Request status and transaction history</h2>
        </div>
        {requests.length === 0 ? (
          <div className="empty-state">
            <strong>{params.requestsCursor ? "No deposit requests on this page" : "No deposit requests"}</strong>
            <span>Requests and all test events will be labelled simulation-only.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Created</th>
                  <th>Requested amount</th>
                  <th>Network / token</th>
                  <th>Verification status</th>
                  <th>Ledger status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((request) => (
                  <tr key={request.id}>
                    <td>{request.createdAt.toLocaleString()}<br /><span className="muted-note">SIMULATION ONLY</span></td>
                    <td>{formatBaseUnits(request.amountBaseUnits, request.simulationDecimals)} {request.assetCode} (test units)</td>
                    <td>Live network not selected<br />Live contract not configured</td>
                    <td><span className="state-pill">{statusLabel[request.status]}</span></td>
                    <td>
                      {request.ledgerTransactionId ? (
                        <>
                          <span className="state-pill">Ledger recorded · simulated</span>
                          <br /><span className="mono-cell">{request.ledgerTransactionId}</span>
                        </>
                      ) : "Not recorded"}
                    </td>
                    <td>
                      {request.status === "REQUESTED" ||
                      request.status === "PENDING_VERIFICATION" ? (
                        <form action={cancelDepositRequestAction} className="inline-action">
                          <input name="requestId" type="hidden" value={request.id} />
                          {params.requestsCursor && <input name="requestsCursor" type="hidden" value={params.requestsCursor} />}
                          <input name="requestsDirection" type="hidden" value={requestsDirection} />
                          <button className="small-button small-button-muted" type="submit">
                            Cancel request
                          </button>
                        </form>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <CursorPagination
          path="/dashboard/deposits"
          cursorName="requestsCursor"
          cursor={params.requestsCursor}
          directionName="requestsDirection"
          direction={requestsDirection}
          previousCursor={requestPage.previousCursor}
          nextCursor={requestPage.nextCursor}
          query={page > 1 ? { depositsPage: String(page) } : {}}
          title="Simulation deposit requests"
        />
      </section>

      {requests.map((request) => (
        <section
          aria-labelledby={`deposit-events-${request.id}`}
          className="portal-section"
          key={`${request.id}-history`}
        >
          <div className="portal-section-heading">
            <h2 id={`deposit-events-${request.id}`}>
              History · {request.id}
            </h2>
          </div>
          {request.events.length === 0 && request.verificationEvents.length === 0 ? (
            <div className="empty-state">
              <strong>No verification events</strong>
              <span>The request has not entered the simulator.</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Date</th><th>Event</th><th>Result</th><th>Evidence</th></tr>
                </thead>
                <tbody>
                  {request.events.map((event) => (
                    <tr key={event.id}>
                      <td>{event.createdAt.toLocaleString()}</td>
                      <td>{event.eventType}</td>
                      <td>{event.fromStatus ?? "—"} → {event.toStatus ?? "—"}</td>
                      <td>{event.reason}</td>
                    </tr>
                  ))}
                  {request.verificationEvents.map((event) => (
                    <tr key={event.id}>
                      <td>{event.createdAt.toLocaleString()}</td>
                      <td>SIMULATED PROVIDER EVENT</td>
                      <td>
                        {event.result}
                        <br />Signature {event.signatureVerified ? "verified in simulation" : "not verified"}
                      </td>
                      <td className="mono-cell">
                        {event.network} · {event.tokenContract}
                        <br />{event.transactionHash}
                        <br />{event.resultReason}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </main>
  );
}
