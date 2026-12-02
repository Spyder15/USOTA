import { reviewDepositRecord, reviewWithdrawalRecord } from "@app/admin/actions";
import { getAdminFinancialRecords } from "@/server/admin";
import { formatBaseUnits } from "@/lib/money";
import { requireFinancialAdmin } from "@/lib/access";
import { getAdminRetopupRequests } from "@/server/retopup";
import { getAdminContributionHistory } from "@/server/ledger";
import { startRetopupReviewAction } from "./retopup-actions";
import { depositReviewReasons, getDepositReviewHistory } from "@/server/deposit-records";
import { depositRecordStatusLabel } from "@/lib/deposit-records";
import { pageResult, parsePage } from "@/lib/pagination";
import { Pagination } from "@app/ui/pagination";

export const dynamic = "force-dynamic";

type AdminRecordsPageProps = {
  searchParams: Promise<{ updated?: string; error?: string; contributionsPage?: string; retopupsPage?: string; depositsPage?: string; withdrawalsPage?: string }>;
};

export default async function AdminRecordsPage({
  searchParams,
}: AdminRecordsPageProps) {
  await requireFinancialAdmin();
  const params = await searchParams;
  const pages = {
    contributionsPage: parsePage(params.contributionsPage), retopupsPage: parsePage(params.retopupsPage),
    depositsPage: parsePage(params.depositsPage), withdrawalsPage: parsePage(params.withdrawalsPage),
  };
  const [records, retopupRows, contributionRows] = await Promise.all([
    getAdminFinancialRecords(pages.depositsPage, pages.withdrawalsPage),
    getAdminRetopupRequests(undefined, pages.retopupsPage),
    getAdminContributionHistory(undefined, pages.contributionsPage),
  ]);
  const depositPage = pageResult(records.deposits);
  const withdrawalPage = pageResult(records.withdrawals);
  const retopupPage = pageResult(retopupRows);
  const contributionPage = pageResult(contributionRows);
  const deposits = depositPage.items, withdrawals = withdrawalPage.items;
  const retopups = retopupPage.items, contributions = contributionPage.items;
  const depositHistory = await getDepositReviewHistory(deposits.map((record) => record.id));

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Administration</span>
          <h1>Deposit & withdrawal records</h1>
          <p>Review existing records only. No records are fabricated by this interface.</p>
        </div>
      </div>
      {params.updated && <p aria-live="polite" className="notice notice-success">{params.updated === "retopup" ? "Review started and audit logged. Eligibility remains undecided." : params.updated === "deposit-duplicate" ? "This review state was already recorded; no duplicate event was created." : "Record state updated and audit logged."}</p>}
      {params.error && <p aria-live="polite" className="notice notice-error">{params.error === "deposit-conflict" ? "The deposit was already marked failed with a different or unavailable reason; no change was made." : "This record transition is not permitted or the request is unavailable."}</p>}
      <section aria-labelledby="admin-contributions-title" className="portal-section">
        <div className="portal-section-heading"><h2 id="admin-contributions-title">Posted contribution history</h2></div>
        {contributions.length === 0 ? <div className="empty-state"><strong>No posted contributions on this page</strong></div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Recorded (UTC)</th><th>Member</th><th>Phase</th><th>Principal</th><th>Token</th><th>Investment status</th><th>References</th></tr></thead>
            <tbody>{contributions.map((record) => <tr key={record.id}>
              <td><time dateTime={record.createdAt.toISOString()}>{record.createdAt.toISOString()}</time></td><td>{record.userName}</td><td>{record.phase}</td>
              <td>{formatBaseUnits(record.principalBaseUnits, record.tokenDecimals)} {record.assetCode}</td>
              <td>{record.network}<br /><span className="mono-cell">{record.tokenContract}</span></td>
              <td>{record.status}</td><td className="mono-cell">Ledger: {record.ledgerTransactionId}<br />Deposit: {record.depositRecordId}<br />Chain: {record.transactionHash ?? "Unavailable"}</td>
            </tr>)}</tbody>
          </table><p className="muted-note">These entries are not a payout balance.</p></div>
        )}
        <Pagination path="/admin/records" name="contributionsPage" page={pages.contributionsPage} pages={pages} hasNextPage={contributionPage.hasNextPage} label="admin-contributions-title" title="Posted contributions" />
      </section>
      <section aria-labelledby="admin-retopups-title" className="portal-section">
        <div className="portal-section-heading"><h2 id="admin-retopups-title">Re-top-up requests</h2></div>
        <p>Requests only; eligibility is undecided and no contribution or payment is created.</p>
        {retopups.length === 0 ? <div className="empty-state"><strong>No re-top-up requests on this page</strong></div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Member</th><th>Requested</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>{retopups.map((request) => <tr key={request.id}>
              <td>{request.userName}<br /><span className="muted-note">{request.email}</span></td>
              <td>{request.createdAt.toLocaleString()}</td>
              <td>{formatBaseUnits(request.requestedBaseUnits, 36)} USDT</td>
              <td><span className="state-pill">{request.status === "WITHDRAWN" ? "Withdrawn" : request.status === "UNDER_REVIEW" ? "Under review" : "Requested"}</span>{request.status !== "WITHDRAWN" && <><br /><span className="muted-note">Eligibility not determined</span></>}</td>
              <td>{request.status === "REQUESTED" && <form action={startRetopupReviewAction}>
                <input name="requestId" type="hidden" value={request.id} />
                <input name="retopupsPage" type="hidden" value={pages.retopupsPage} />
                <button className="small-button" type="submit">Start review</button>
              </form>}</td>
            </tr>)}</tbody>
          </table></div>
        )}
        <Pagination path="/admin/records" name="retopupsPage" page={pages.retopupsPage} pages={pages} hasNextPage={retopupPage.hasNextPage} label="admin-retopups-title" title="Re-top-up requests" />
      </section>
      <section aria-labelledby="admin-deposits-title" className="portal-section">
        <div className="portal-section-heading"><h2 id="admin-deposits-title">Deposits</h2></div>
        <p>Live verification is unavailable. Reviewing or failing a record does not confirm a payment or post a contribution.</p>
        {deposits.length === 0 ? (
          <div className="empty-state">
            <strong>No deposit records on this page</strong>
            <span>Chain verification and real-money deposit creation are disabled.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>User</th><th>Amount</th><th>Network</th><th>Transaction</th><th>Status</th><th>Review</th></tr></thead>
              <tbody>
                {deposits.map((record) => (
                  <tr key={record.id}>
                    <td>{record.userName}<br /><span className="muted-note">{record.email}</span></td>
                    <td>{record.tokenDecimals === null ? "Decimals pending" : `${formatBaseUnits(record.amountBaseUnits, record.tokenDecimals)} ${record.assetCode}`}</td>
                    <td>{record.network ?? "Not configured"}</td>
                    <td className="mono-cell">{record.transactionHash ?? "—"}</td>
                    <td><span className="state-pill">{depositRecordStatusLabel(record.status)}</span></td>
                    <td>
                      {record.status === "PENDING" || record.status === "UNDER_REVIEW" ? (
                        <form action={reviewDepositRecord} className="inline-action">
                          <input name="recordId" type="hidden" value={record.id} />
                          <input name="depositsPage" type="hidden" value={pages.depositsPage} />
                          {record.status === "PENDING" && <button className="small-button" name="status" type="submit" value="UNDER_REVIEW">Review</button>}
                          <label>Failure reason <select name="reason" defaultValue="INCOMPLETE">
                            {Object.entries(depositReviewReasons).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                          </select></label>
                          <button className="small-button small-button-muted" name="status" type="submit" value="FAILED">Mark review failed</button>
                        </form>
                      ) : null}
                      <button className="small-button" type="button" disabled>Verify via provider unavailable</button>
                      {depositHistory.some((event) => event.targetId === record.id) && <details>
                        <summary>Review audit history</summary>
                        {depositHistory.filter((event) => event.targetId === record.id).map((event) => {
                          const metadata = event.metadata && typeof event.metadata === "object" ? event.metadata : {};
                          const reason = "reason" in metadata && typeof metadata.reason === "string" && Object.hasOwn(depositReviewReasons, metadata.reason)
                            ? depositReviewReasons[metadata.reason as keyof typeof depositReviewReasons] : null;
                          return <p key={event.id}>{event.createdAt.toISOString()} · {event.actorUserId} · {("fromStatus" in metadata ? String(metadata.fromStatus) : "Previous status unavailable")} → {("status" in metadata ? String(metadata.status) : "Unavailable")}{reason ? ` · ${reason}` : ""}</p>;
                        })}
                      </details>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination path="/admin/records" name="depositsPage" page={pages.depositsPage} pages={pages} hasNextPage={depositPage.hasNextPage} label="admin-deposits-title" title="Deposits" />
      </section>
      <section aria-labelledby="admin-withdrawals-title" className="portal-section">
        <div className="portal-section-heading"><h2 id="admin-withdrawals-title">Withdrawals</h2></div>
        {withdrawals.length === 0 ? (
          <div className="empty-state">
            <strong>No withdrawal records on this page</strong>
            <span>Withdrawal requests and transfers remain disabled pending approved eligibility rules.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>User</th><th>Amount</th><th>Network</th><th>Transaction</th><th>Status</th><th>Review</th></tr></thead>
              <tbody>
                {withdrawals.map((record) => (
                  <tr key={record.id}>
                    <td>{record.userName}<br /><span className="muted-note">{record.email}</span></td>
                    <td>{record.tokenDecimals === null ? "Decimals pending" : `${formatBaseUnits(record.amountBaseUnits, record.tokenDecimals)} ${record.assetCode}`}</td>
                    <td>{record.network ?? "Not configured"}</td>
                    <td className="mono-cell">{record.transactionHash ?? "—"}</td>
                    <td><span className="state-pill">{record.status}</span></td>
                    <td>
                      {record.status === "REQUESTED" || record.status === "UNDER_REVIEW" ? (
                        <form action={reviewWithdrawalRecord} className="inline-action">
                          <input name="recordId" type="hidden" value={record.id} />
                          <input name="withdrawalsPage" type="hidden" value={pages.withdrawalsPage} />
                          {record.status === "REQUESTED" && <button className="small-button" name="status" type="submit" value="UNDER_REVIEW">Review</button>}
                          <button className="small-button small-button-muted" name="status" type="submit" value="REJECTED">Reject</button>
                        </form>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination path="/admin/records" name="withdrawalsPage" page={pages.withdrawalsPage} pages={pages} hasNextPage={withdrawalPage.hasNextPage} label="admin-withdrawals-title" title="Withdrawals" />
      </section>
      <div className="pending-rule-note">
        Admin actions cannot mark a deposit confirmed, approve a withdrawal, or record a payout. Such transitions need independent verification and approved rules.
      </div>
    </main>
  );
}
