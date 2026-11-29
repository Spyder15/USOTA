import { getDashboardData } from "@/server/dashboard";
import { requireUser } from "@/lib/access";
import { formatBaseUnits } from "@/lib/money";

export const dynamic = "force-dynamic";

function amountLabel(amount: string, assetCode: string, decimals: number | null) {
  return decimals === null
    ? "Token configuration pending"
    : `${formatBaseUnits(amount, decimals)} ${assetCode}`;
}

export default async function ActivityPage() {
  const session = await requireUser();
  const { deposits, withdrawals, ledgerEntries } = await getDashboardData(
    session.user.id,
  );

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Account activity</span>
          <h1>Investment & transaction history</h1>
          <p>
            This page shows database records only. Deposits, investment
            enrollment, returns, and payouts are not enabled.
          </p>
        </div>
      </div>

      <section aria-labelledby="activity-ledger-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="activity-ledger-title">Financial ledger</h2>
        </div>
        {ledgerEntries.length === 0 ? (
          <div className="empty-state">
            <strong>No ledger entries</strong>
            <span>Only recorded entries will appear here; no balances are estimated.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Network</th>
                </tr>
              </thead>
              <tbody>
                {ledgerEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.createdAt.toLocaleDateString()}</td>
                    <td>{entry.entryType}</td>
                    <td>
                      {amountLabel(
                        entry.amountBaseUnits,
                        entry.assetCode,
                        entry.tokenDecimals,
                      )}
                    </td>
                    <td>
                      <span className="state-pill">{entry.status}</span>
                    </td>
                    <td>{entry.network ?? "Not configured"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="activity-deposits-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="activity-deposits-title">Deposit records</h2>
        </div>
        {deposits.length === 0 ? (
          <div className="empty-state">
            <strong>No deposit records</strong>
            <span>Real USDT deposit creation and chain verification are disabled.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Network</th>
                  <th>Status</th>
                  <th>Transaction</th>
                </tr>
              </thead>
              <tbody>
                {deposits.map((deposit) => (
                  <tr key={deposit.id}>
                    <td>{deposit.createdAt.toLocaleDateString()}</td>
                    <td>
                      {amountLabel(
                        deposit.amountBaseUnits,
                        deposit.assetCode,
                        deposit.tokenDecimals,
                      )}
                    </td>
                    <td>{deposit.network ?? "Not configured"}</td>
                    <td>
                      <span className="state-pill">{deposit.status}</span>
                    </td>
                    <td className="mono-cell">{deposit.transactionHash ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="activity-withdrawals-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="activity-withdrawals-title">Withdrawal records</h2>
        </div>
        {withdrawals.length === 0 ? (
          <div className="empty-state">
            <strong>No withdrawal records</strong>
            <span>Withdrawal requests and transfers remain disabled.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Network</th>
                  <th>Status</th>
                  <th>Transaction</th>
                </tr>
              </thead>
              <tbody>
                {withdrawals.map((withdrawal) => (
                  <tr key={withdrawal.id}>
                    <td>{withdrawal.createdAt.toLocaleDateString()}</td>
                    <td>
                      {amountLabel(
                        withdrawal.amountBaseUnits,
                        withdrawal.assetCode,
                        withdrawal.tokenDecimals,
                      )}
                    </td>
                    <td>{withdrawal.network ?? "Not configured"}</td>
                    <td>
                      <span className="state-pill">{withdrawal.status}</span>
                    </td>
                    <td className="mono-cell">{withdrawal.transactionHash ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="pending-rule-note">
        No investment account or payout entitlement is calculated from these
        records. Pending terms must be approved before those features can be enabled.
      </div>
    </main>
  );
}
