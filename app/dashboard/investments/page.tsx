import { randomUUID } from "node:crypto";
import { requestRetopupAction, withdrawRetopupAction } from "./actions";
import { requireFinancialUser } from "@/lib/access";
import { formatBaseUnits } from "@/lib/money";
import { getMemberInvestmentAccounts } from "@/server/ledger";
import { getMemberRetopupRequests } from "@/server/retopup";
import { pageResult, parsePage } from "@/lib/pagination";
import { Pagination } from "@app/ui/pagination";
import { CursorPagination } from "@app/ui/cursor-pagination";

export const dynamic = "force-dynamic";

export default async function MemberInvestmentsPage({ searchParams }: {
  searchParams: Promise<{
    notice?: string; error?: string; retopupsPage?: string;
    investmentsCursor?: string; investmentsDirection?: string;
  }>;
}) {
  const session = await requireFinancialUser();
  const params = await searchParams;
  const page = parsePage(params.retopupsPage);
  const investmentsDirection = params.investmentsDirection === "previous" ? "previous" : "next";
  const [accounts, requestRows] = await Promise.all([
    getMemberInvestmentAccounts(session.user.id, undefined, params.investmentsCursor, investmentsDirection),
    getMemberRetopupRequests(session.user.id, undefined, page),
  ]);
  const requestPage = pageResult(requestRows);
  const requests = requestPage.items;
  const caps = accounts.capBases;

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Member area</span>
          <h1>Investment accounts</h1>
          <p>
            This read-only view includes only investment accounts linked to a
            posted, verified-deposit ledger transaction.
          </p>
        </div>
      </div>

      <section aria-labelledby="retopup-title" className="portal-section">
        <div className="portal-section-heading"><h2 id="retopup-title">Re-top-up requests</h2></div>
        <p>A request records interest only. Eligibility, payment, token network and acceptance are not determined; no contribution is created and no funds are moved.</p>
        {params.notice && <p className="notice notice-success" aria-live="polite">{params.notice === "withdrawn" ? "Request withdrawn. No payment or contribution was created." : params.notice === "duplicate" ? "This request was already recorded." : "Request recorded; eligibility is not yet determined."}</p>}
        {params.error && <p className="notice notice-error" aria-live="polite">{params.error === "request-unavailable" ? "This request is unavailable." : params.error === "conflict" ? "This request was already submitted with a different amount; submit a new request." : "Enter a positive amount with up to 36 decimal places."}</p>}
        <form action={requestRetopupAction} className="review-form">
          <input type="hidden" name="idempotencyKey" value={randomUUID()} />
          <label>Requested amount (USDT) <input name="amount" inputMode="decimal" maxLength={79} required /></label>
          <button className="small-button" type="submit">Record request</button>
        </form>
        {requests.length > 0 && <div className="table-wrap">
          <table>
            <thead><tr><th>Requested</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>{requests.map((request) => <tr key={request.id}>
              <td>{request.createdAt.toLocaleString()}</td>
              <td>{formatBaseUnits(request.requestedBaseUnits, 36)} USDT</td>
              <td><span className="state-pill">{request.status === "WITHDRAWN" ? "Withdrawn" : request.status === "UNDER_REVIEW" ? "Under review" : "Requested"}</span>{request.status !== "WITHDRAWN" && <><br /><span className="muted-note">Eligibility not determined</span></>}</td>
              <td>{request.status !== "WITHDRAWN" && <form action={withdrawRetopupAction}>
                <input name="requestId" type="hidden" value={request.id} />
                <input name="retopupsPage" type="hidden" value={page} />
                <button className="small-button small-button-muted" type="submit">Withdraw request</button>
              </form>}</td>
            </tr>)}</tbody>
          </table>
          <p className="muted-note">These requests are not verified contributions.</p>
        </div>}
        {requests.length === 0 && <div className="empty-state"><strong>No re-top-up requests on this page</strong></div>}
        <Pagination path="/dashboard/investments" name="retopupsPage" page={page} hasNextPage={requestPage.hasNextPage} label="retopup-title" title="Re-top-up requests" />
      </section>

      {caps.length > 0 && (
        <section aria-labelledby="cap-basis-title" className="portal-section">
          <div className="portal-section-heading"><h2 id="cap-basis-title">Crowdfunding cap basis</h2></div>
          <p>Three times recorded eligible crowdfunding self-investment, grouped by token. Rewards are not investment. Earnings counted against this cap and re-top-up eligibility are not yet defined; these figures are not a withdrawable balance.</p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Network</th><th>Token contract</th><th>Recorded self-investment</th><th>3× basis</th></tr></thead>
              <tbody>
                {caps.map((cap) => (
                  <tr key={JSON.stringify([cap.assetCode, cap.tokenDecimals, cap.network, cap.tokenContract])}>
                    <td>{cap.network}</td><td className="mono-cell">{cap.tokenContract}</td>
                    <td>{formatBaseUnits(cap.selfInvestmentBaseUnits, cap.tokenDecimals)} {cap.assetCode}</td>
                    <td>{formatBaseUnits(cap.capBaseUnits, cap.tokenDecimals)} {cap.assetCode}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {accounts.items.length === 0 ? (
        <div className="empty-state">
          <strong>{params.investmentsCursor ? "No verified accounts on this page" : "No verified investment accounts"}</strong>
          <span>
            No account is created from a pending deposit or a projected amount.
            Real deposits and investment calculations remain disabled.
          </span>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Created</th>
                <th>Phase</th>
                <th>Verified principal</th>
                <th>Network</th>
                <th>Status</th>
                <th>Source transaction</th>
              </tr>
            </thead>
            <tbody>
              {accounts.items.map((account) => (
                <tr key={account.id}>
                  <td>{account.createdAt.toLocaleDateString()}</td>
                  <td>{account.phase}</td>
                  <td>
                    {formatBaseUnits(account.principalBaseUnits, account.tokenDecimals)}{" "}
                    {account.assetCode}
                  </td>
                  <td>{account.network}</td>
                  <td>
                    <span className="state-pill">{account.status}</span>
                  </td>
                  <td className="mono-cell">{account.transactionHash ?? "Unavailable"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <CursorPagination
        path="/dashboard/investments"
        cursorName="investmentsCursor"
        cursor={params.investmentsCursor}
        directionName="investmentsDirection"
        direction={investmentsDirection}
        previousCursor={accounts.previousCursor}
        nextCursor={accounts.nextCursor}
        query={page > 1 ? { retopupsPage: String(page) } : {}}
        title="Verified investment accounts"
      />

      {accounts.items.map((account) => (
        <section
          aria-labelledby={`investment-events-${account.id}`}
          className="portal-section"
          key={`${account.id}-events`}
        >
          <div className="portal-section-heading">
            <h2 id={`investment-events-${account.id}`}>
              Account history · {account.phase}
            </h2>
          </div>
          {account.events.length === 0 ? (
            <div className="empty-state">
              <strong>No account history events</strong>
              <span>Only persisted status events are shown.</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Date</th><th>Action</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {account.events.map((event) => (
                    <tr key={`${account.id}-${event.createdAt.toISOString()}-${event.action}`}>
                      <td>{event.createdAt.toLocaleString()}</td>
                      <td>{event.action}</td>
                      <td>{event.status}</td>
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
