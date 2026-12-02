import Link from "next/link";
import { getAdminOverview } from "@/server/admin";
import { requireFinancialAdmin } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  await requireFinancialAdmin();
  const overview = await getAdminOverview();
  const stats = [
    { label: "Accounts", value: overview.users },
    { label: "KYC requests", value: overview.kycSubmissions },
    { label: "Deposit records", value: overview.deposits },
    { label: "Withdrawal records", value: overview.withdrawals },
  ];

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Administration</span>
          <h1>Platform overview</h1>
          <p>Restricted tools. Sensitive actions are recorded in the audit log.</p>
        </div>
      </div>
      <div className="admin-stats">
        {stats.map((stat) => (
          <article className="summary-card admin-stat" key={stat.label}>
            <span>{stat.label}</span>
            <strong>{stat.value}</strong>
          </article>
        ))}
      </div>
      <section aria-label="Admin tools" className="admin-tool-grid">
        <Link className="admin-tool" href="/admin/users">
          <span className="section-kicker">Accounts</span>
          <strong>User management</strong>
          <span>Search accounts and suspend or restore standard users.</span>
        </Link>
        <Link className="admin-tool" href="/admin/kyc">
          <span className="section-kicker">Verification</span>
          <strong>KYC status review</strong>
          <span>Review request metadata. Identity document collection is gated.</span>
        </Link>
        <Link className="admin-tool" href="/admin/records">
          <span className="section-kicker">Operations</span>
          <strong>Deposit & withdrawal records</strong>
          <span>Review existing records without fabricating chain confirmations or payouts.</span>
        </Link>
        <Link className="admin-tool" href="/admin/ledger">
          <span className="section-kicker">Audit</span>
          <strong>Financial ledger & audit history</strong>
          <span>Read persisted ledger entries and traceable admin actions.</span>
        </Link>
        <Link className="admin-tool" href="/admin/monthly-roi">
          <span className="section-kicker">Monthly closing</span>
          <strong>Monthly ROI input</strong>
          <span>Record and review performance inputs without posting returns.</span>
        </Link>
        <Link className="admin-tool" href="/admin/rules">
          <span className="section-kicker">Configuration</span>
          <strong>Business-rule status</strong>
          <span>See confirmed, pending, and disabled rules without activating them.</span>
        </Link>
      </section>
      <div className="pending-rule-note">
        Real deposits, withdrawal approvals, payouts, and financial rule
        calculations are disabled pending required approvals.
      </div>
    </main>
  );
}
