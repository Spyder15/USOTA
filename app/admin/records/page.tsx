import { reviewDepositRecord, reviewWithdrawalRecord } from "@app/admin/actions";
import { getAdminFinancialRecords } from "@/server/admin";
import { formatBaseUnits } from "@/lib/money";

export const dynamic = "force-dynamic";

type AdminRecordsPageProps = {
  searchParams: Promise<{ updated?: string; error?: string }>;
};

export default async function AdminRecordsPage({
  searchParams,
}: AdminRecordsPageProps) {
  const params = await searchParams;
  const { deposits, withdrawals } = await getAdminFinancialRecords();

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Administration</span>
          <h1>Deposit & withdrawal records</h1>
          <p>Review existing records only. No records are fabricated by this interface.</p>
        </div>
      </div>
      {params.updated && <p aria-live="polite" className="notice notice-success">Record state updated and audit logged.</p>}
      {params.error && <p aria-live="polite" className="notice notice-error">This record transition is not permitted.</p>}
      <section aria-labelledby="admin-deposits-title" className="portal-section">
        <div className="portal-section-heading"><h2 id="admin-deposits-title">Deposits</h2></div>
        {deposits.length === 0 ? (
          <div className="empty-state">
            <strong>No deposit records</strong>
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
                    <td><span className="state-pill">{record.status}</span></td>
                    <td>
                      {record.status === "PENDING" || record.status === "UNDER_REVIEW" ? (
                        <form action={reviewDepositRecord} className="inline-action">
                          <input name="recordId" type="hidden" value={record.id} />
                          {record.status === "PENDING" && <button className="small-button" name="status" type="submit" value="UNDER_REVIEW">Review</button>}
                          <button className="small-button small-button-muted" name="status" type="submit" value="FAILED">Mark failed</button>
                        </form>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-labelledby="admin-withdrawals-title" className="portal-section">
        <div className="portal-section-heading"><h2 id="admin-withdrawals-title">Withdrawals</h2></div>
        {withdrawals.length === 0 ? (
          <div className="empty-state">
            <strong>No withdrawal records</strong>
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
      </section>
      <div className="pending-rule-note">
        Admin actions cannot mark a deposit confirmed, approve a withdrawal, or record a payout. Such transitions need independent verification and approved rules.
      </div>
    </main>
  );
}
