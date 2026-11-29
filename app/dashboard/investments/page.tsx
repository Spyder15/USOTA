import { requireUser } from "@/lib/access";
import { formatBaseUnits } from "@/lib/money";
import { getMemberInvestmentAccounts } from "@/server/ledger";

export const dynamic = "force-dynamic";

export default async function MemberInvestmentsPage() {
  const session = await requireUser();
  const accounts = await getMemberInvestmentAccounts(session.user.id);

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

      {accounts.length === 0 ? (
        <div className="empty-state">
          <strong>No verified investment accounts</strong>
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
              {accounts.map((account) => (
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

      {accounts.map((account) => (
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
