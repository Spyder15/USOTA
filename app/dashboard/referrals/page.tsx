import { getDashboardData, getMemberDirectReferrals } from "@/server/dashboard";
import { requireFinancialUser } from "@/lib/access";
import { CursorPagination } from "@app/ui/cursor-pagination";

export const dynamic = "force-dynamic";

export default async function ReferralsPage({ searchParams }: {
  searchParams: Promise<{ cursor?: string; direction?: string }>;
}) {
  const session = await requireFinancialUser();
  const params = await searchParams;
  const direction = params.direction === "previous" ? "previous" : "next";
  const [{ user }, referralPage] = await Promise.all([
    getDashboardData(session.user.id),
    getMemberDirectReferrals(session.user.id, params.cursor, direction),
  ]);
  const directReferrals = referralPage.items;
  const referralUrl = new URL("/register", process.env.BETTER_AUTH_URL);
  referralUrl.searchParams.set("ref", user?.referralCode ?? "");

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Referral overview</span>
          <h1>Direct referrals</h1>
          <p>
            Direct signup attribution is recorded from a referral code. No
            referral earnings or binary volume are calculated.
          </p>
        </div>
      </div>

      <section aria-label="Referral link" className="portal-panel">
        <div>
          <span className="panel-label">Your referral code</span>
          <h2 className="mono-cell">{user?.referralCode ?? "Unavailable"}</h2>
          <p>Share the registration link to attribute a direct signup.</p>
        </div>
        <div className="referral-link-wrap">
          <span className="panel-label">Registration link</span>
          <a className="referral-link" href={referralUrl.toString()}>
            {referralUrl.toString()}
          </a>
        </div>
      </section>

      <section aria-labelledby="referral-team-title" className="portal-section">
        <div className="portal-section-heading">
          <div>
            <span className="section-kicker">Team structure</span>
            <h2 id="referral-team-title">Directly referred accounts</h2>
          </div>
          <span className="state-pill">{referralPage.totalCount} accounts</span>
        </div>
        {directReferrals.length === 0 ? (
          <div className="empty-state">
            <strong>No direct referrals yet</strong>
            <span>
              Accounts that register with your code will appear here. No
              accounts or financial activity are generated automatically.
            </span>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Joined</th>
                    <th>Relationship</th>
                    <th>Verified deposit activity</th>
                  </tr>
                </thead>
                <tbody>
                  {directReferrals.map((member) => (
                    <tr key={member.id}>
                      <td>{member.name}</td>
                      <td>{member.createdAt.toLocaleDateString()}</td>
                      <td>Direct referral</td>
                      <td>{member.verifiedDepositCount} ledger-recorded deposits</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <CursorPagination
          path="/dashboard/referrals"
          cursor={params.cursor}
          direction={direction}
          previousCursor={referralPage.previousCursor}
          nextCursor={referralPage.nextCursor}
          title="Direct referrals"
        />
      </section>

      <div className="pending-rule-note">
        Verified activity counts include only posted, ledger-backed deposit
        records and exclude simulations. Deposit amounts and earnings are not
        shown. This is activity only, not referral income. Binary placement,
        left/right legs, matched volume, carry-forward, and referral payout
        rules remain disabled.
      </div>
    </main>
  );
}
