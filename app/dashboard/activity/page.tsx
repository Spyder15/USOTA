import { getDashboardData } from "@/server/dashboard";
import { requireFinancialUser } from "@/lib/access";
import { formatBaseUnits } from "@/lib/money";
import { getMemberLedgerPostings } from "@/server/ledger";
import { pageResult, parsePage } from "@/lib/pagination";
import { Pagination } from "@app/ui/pagination";

export const dynamic = "force-dynamic";

function amountLabel(amount: string, assetCode: string, decimals: number | null) {
  return decimals === null
    ? "Token configuration pending"
    : `${formatBaseUnits(amount, decimals)} ${assetCode}`;
}

export default async function ActivityPage({ searchParams }: {
  searchParams: Promise<{ postingsPage?: string; entriesPage?: string; depositsPage?: string; withdrawalsPage?: string }>;
}) {
  const session = await requireFinancialUser();
  const params = await searchParams;
  const pages = {
    postingsPage: parsePage(params.postingsPage), entriesPage: parsePage(params.entriesPage),
    depositsPage: parsePage(params.depositsPage), withdrawalsPage: parsePage(params.withdrawalsPage),
  };
  const [data, postingRows] = await Promise.all([
    getDashboardData(session.user.id, { deposits: pages.depositsPage, withdrawals: pages.withdrawalsPage, ledgerEntries: pages.entriesPage }),
    getMemberLedgerPostings(session.user.id, undefined, pages.postingsPage),
  ]);
  const postingPage = pageResult(postingRows), entryPage = pageResult(data.ledgerEntries);
  const depositPage = pageResult(data.deposits), withdrawalPage = pageResult(data.withdrawals);
  const postings = postingPage.items, ledgerEntries = entryPage.items;
  const deposits = depositPage.items, withdrawals = withdrawalPage.items;

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Account activity</span>
          <h1>Investment & transaction history</h1>
          <p>
            This page shows database records only. Deposits, investment
            enrollment, returns, and payouts are not enabled. Each history has
            independent pages.
          </p>
        </div>
      </div>

      <section aria-labelledby="activity-postings-title" className="portal-section">
        <div className="portal-section-heading"><h2 id="activity-postings-title">Account postings</h2></div>
        <p>Only postings to your ledger accounts are shown. Times are recorded in UTC. Debits and credits are accounting entries, not a payable or withdrawable balance.</p>
        {postings.length === 0 ? (
          <div className="empty-state"><strong>No account postings on this page</strong></div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Posting recorded (UTC)</th><th>Transaction</th><th>Direction</th><th>Amount</th><th>Token</th><th>Internal references</th></tr></thead>
              <tbody>{postings.map((posting) => (
                <tr key={posting.id}>
                  <td><time dateTime={posting.createdAt.toISOString()}>{posting.createdAt.toISOString()}</time></td>
                  <td>{posting.eventType}<br /><span className="state-pill">{posting.status}</span></td>
                  <td>{posting.direction}</td>
                  <td>{amountLabel(posting.amountBaseUnits, posting.assetCode, posting.tokenDecimals)}</td>
                  <td>{posting.network}<br /><span className="mono-cell">{posting.tokenContract}</span></td>
                  <td className="mono-cell">Ledger transaction: {posting.transactionId}{posting.originalTransactionId && <><br />Reverses ledger transaction: {posting.originalTransactionId}</>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <Pagination path="/dashboard/activity" name="postingsPage" page={pages.postingsPage} pages={pages} hasNextPage={postingPage.hasNextPage} label="activity-postings-title" title="Account postings" />
      </section>

      <section aria-labelledby="activity-ledger-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="activity-ledger-title">Legacy financial entries</h2>
        </div>
        <p>These are historical records and their recorded statuses; they are not proof of independently verified payments or payable balances.</p>
        <p>Monthly ROI distribution is not configured. Admin performance inputs do not create member returns or ledger postings.</p>
        {ledgerEntries.length === 0 ? (
          <div className="empty-state">
            <strong>No ledger entries on this page</strong>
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
        <Pagination path="/dashboard/activity" name="entriesPage" page={pages.entriesPage} pages={pages} hasNextPage={entryPage.hasNextPage} label="activity-ledger-title" title="Legacy financial entries" />
      </section>

      <section aria-labelledby="activity-deposits-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="activity-deposits-title">Deposit records</h2>
        </div>
        {deposits.length === 0 ? (
          <div className="empty-state">
            <strong>No deposit records on this page</strong>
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
        <Pagination path="/dashboard/activity" name="depositsPage" page={pages.depositsPage} pages={pages} hasNextPage={depositPage.hasNextPage} label="activity-deposits-title" title="Deposit records" />
      </section>

      <section aria-labelledby="activity-withdrawals-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="activity-withdrawals-title">Withdrawal records</h2>
        </div>
        {withdrawals.length === 0 ? (
          <div className="empty-state">
            <strong>No withdrawal records on this page</strong>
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
        <Pagination path="/dashboard/activity" name="withdrawalsPage" page={pages.withdrawalsPage} pages={pages} hasNextPage={withdrawalPage.hasNextPage} label="activity-withdrawals-title" title="Withdrawal records" />
      </section>

      <div className="pending-rule-note">
        No payout entitlement is calculated from these records. Pending terms
        must be approved before earnings and payouts can be enabled.
      </div>
    </main>
  );
}
