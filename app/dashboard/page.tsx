import Link from "next/link";
import { getDashboardData, getLedgerSummaries } from "@/server/dashboard";
import { requireFinancialUser } from "@/lib/access";
import { formatBaseUnits } from "@/lib/money";

export const dynamic = "force-dynamic";

const kycLabels: Record<string, string> = {
  NOT_SUBMITTED: "Not submitted",
  REQUESTED: "Review requested",
  UNDER_REVIEW: "Under review",
  APPROVED: "Approved",
  REJECTED: "Needs attention",
};

function amountLabel(amount: string, assetCode: string, decimals: number | null) {
  if (decimals === null) {
    return "Token configuration pending";
  }
  return `${formatBaseUnits(amount, decimals)} ${assetCode}`;
}

export default async function DashboardPage() {
  const session = await requireFinancialUser();
  const [data, summaries] = await Promise.all([
    getDashboardData(session.user.id),
    getLedgerSummaries(session.user.id),
  ]);

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Member area</span>
          <h1>Account overview</h1>
          <p>Totals below reflect recorded legacy ledger entries. Verified contribution accounts are listed separately.</p>
        </div>
        <Link className="button button-outline" href="/dashboard/kyc">
          KYC status: {kycLabels[data.user?.kycStatus ?? "NOT_SUBMITTED"]}
        </Link>
      </div>

      <section aria-label="Profile" className="portal-panel profile-panel">
        <div>
          <span className="panel-label">Profile</span>
          <h2>{data.user?.name ?? session.user.name}</h2>
          <p>{data.user?.email ?? session.user.email}</p>
          <p>{data.user?.phone ?? "Contact number not provided"}</p>
        </div>
        <div className="profile-state">
          <span className="panel-label">Account status</span>
          <span className="state-pill">{data.user?.accountStatus ?? "ACTIVE"}</span>
        </div>
      </section>

      <section aria-labelledby="investment-title" className="portal-section">
        <div className="portal-section-heading">
          <div>
            <span className="section-kicker">Investment summary</span>
            <h2 id="investment-title">Legacy ledger totals</h2>
          </div>
          <span className="muted-note">
            No return or withdrawal rules are inferred. <Link href="/dashboard/investments">View verified contributions</Link>.
          </span>
        </div>
        {summaries.length === 0 ? (
          <div className="empty-state">
            <strong>No legacy ledger activity</strong>
            <span>Verified contribution accounts are listed separately.</span>
          </div>
        ) : (
          <div className="summary-grid">
            {summaries.map((summary) => (
              <article className="summary-card" key={JSON.stringify([summary.assetCode, summary.tokenDecimals, summary.network, summary.tokenContract])}>
                <span className="summary-asset">
                  {summary.assetCode} · {summary.tokenDecimals} decimals · {summary.network ?? "network pending"}
                </span>
                <div className="summary-line">
                  <span>Principal recorded</span>
                  <strong>{formatBaseUnits(summary.principalBaseUnits, summary.tokenDecimals)}</strong>
                </div>
                <div className="summary-line">
                  <span>Pending returns</span>
                  <strong>{formatBaseUnits(summary.pendingReturnsBaseUnits, summary.tokenDecimals)}</strong>
                </div>
                <div className="summary-line">
                  <span>Verified returns</span>
                  <strong>{formatBaseUnits(summary.verifiedReturnsBaseUnits, summary.tokenDecimals)}</strong>
                </div>
                <div className="summary-line">
                  <span>Referral earnings</span>
                  <strong>{formatBaseUnits(summary.referralEarningsBaseUnits, summary.tokenDecimals)}</strong>
                </div>
                <div className="summary-line">
                  <span>Approved rewards</span>
                  <strong>{formatBaseUnits(summary.approvedRewardsBaseUnits, summary.tokenDecimals)}</strong>
                </div>
                <div className="summary-line">
                  <span>Verified withdrawal entries</span>
                  <strong>{formatBaseUnits(summary.totalPaidBaseUnits, summary.tokenDecimals)}</strong>
                </div>
              </article>
            ))}
          </div>
        )}
        <div className="pending-rule-note">
          Withdrawable balance and remaining cap are not calculated while their
          governing rules remain pending approval.
        </div>
      </section>

      <section aria-labelledby="deposit-history-title" className="portal-section">
        <div className="portal-section-heading">
          <div>
            <span className="section-kicker">Account activity</span>
            <h2 id="deposit-history-title">Deposit history</h2>
          </div>
        </div>
        {data.deposits.length === 0 ? (
          <div className="empty-state">
            <strong>No deposit records</strong>
            <span>USDT network and contract configuration are pending. This account cannot accept deposits.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Date</th><th>Amount</th><th>Network</th><th>Status</th><th>Transaction</th></tr>
              </thead>
              <tbody>
                {data.deposits.map((deposit) => (
                  <tr key={deposit.id}>
                    <td>{deposit.createdAt.toLocaleDateString()}</td>
                    <td>{amountLabel(deposit.amountBaseUnits, deposit.assetCode, deposit.tokenDecimals)}</td>
                    <td>{deposit.network ?? "Not configured"}</td>
                    <td><span className="state-pill">{deposit.status}</span></td>
                    <td className="mono-cell">{deposit.transactionHash ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="transaction-history-title" className="portal-section">
        <div className="portal-section-heading">
          <div>
            <span className="section-kicker">Ledger</span>
            <h2 id="transaction-history-title">Transaction history</h2>
          </div>
        </div>
        {data.ledgerEntries.length === 0 && data.withdrawals.length === 0 ? (
          <div className="empty-state">
            <strong>No transactions recorded</strong>
            <span>Only validated ledger events and tracked requests will appear here.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Date</th><th>Type</th><th>Amount</th><th>Status</th></tr>
              </thead>
              <tbody>
                {data.ledgerEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.createdAt.toLocaleDateString()}</td>
                    <td>{entry.entryType}{entry.network ? ` · ${entry.network}` : ""}</td>
                    <td>{amountLabel(entry.amountBaseUnits, entry.assetCode, entry.tokenDecimals)}</td>
                    <td><span className="state-pill">{entry.status}</span></td>
                  </tr>
                ))}
                {data.withdrawals.map((withdrawal) => (
                  <tr key={withdrawal.id}>
                    <td>{withdrawal.createdAt.toLocaleDateString()}</td>
                    <td>Withdrawal request</td>
                    <td>{amountLabel(withdrawal.amountBaseUnits, withdrawal.assetCode, withdrawal.tokenDecimals)}</td>
                    <td><span className="state-pill">{withdrawal.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
