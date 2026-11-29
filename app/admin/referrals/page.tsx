import Link from "next/link";
import { getAdminReferralRelationships } from "@/server/admin";

export const dynamic = "force-dynamic";

export default async function AdminReferralsPage() {
  const data = await getAdminReferralRelationships();

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Administration</span>
          <h1>Referral relationships</h1>
          <p>
            Read-only view of database-backed direct sponsor links. Nested
            levels show signup attribution only; they do not represent binary
            placement or an earnings calculation.
          </p>
        </div>
      </div>

      <section aria-label="Placement status" className="portal-panel">
        <div>
          <span className="panel-label">Binary placement</span>
          <h2>
            {data.binaryTreeSettings?.placementEnabled
              ? "Enabled"
              : "Disabled"}
          </h2>
        </div>
        <div>
          <span className="panel-label">Volume calculations</span>
          <h2>
            {data.binaryTreeSettings?.volumeCalculationsEnabled
              ? "Enabled"
              : "Disabled"}
          </h2>
        </div>
        <p className="muted-note">
          The schema can store future parent/left/right placements, but no
          placement or volume rule is activated here.
        </p>
      </section>

      <section aria-labelledby="relationships-title" className="portal-section">
        <div className="portal-section-heading">
          <div>
            <span className="section-kicker">Signup attribution</span>
            <h2 id="relationships-title">Sponsor tree</h2>
          </div>
          <span className="state-pill">
            {data.relationships.length} shown
          </span>
        </div>

        {data.relationships.length === 0 ? (
          <div className="empty-state">
            <strong>No member relationships are recorded</strong>
            <span>
              Accounts with a valid referral code attribution will appear here.
            </span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Member / depth</th>
                  <th>Direct sponsor</th>
                  <th>Referral code</th>
                  <th>Verified deposits</th>
                  <th>Binary placement</th>
                  <th>Joined</th>
                </tr>
              </thead>
              <tbody>
                {data.relationships.map((member) => (
                  <tr key={member.id}>
                    <td>
                      <div
                        style={{
                          paddingInlineStart: `${Math.min(member.depth, 8) * 16}px`,
                        }}
                      >
                        <strong>{member.name}</strong>
                        <br />
                        <span className="muted-note">
                          {member.email} · depth {member.depth}
                        </span>
                      </div>
                    </td>
                    <td>
                      {member.relationshipState === "ROOT"
                        ? "No sponsor"
                        : (member.sponsorName ?? "Sponsor outside displayed set")}
                      {member.sponsorEmail && (
                        <>
                          <br />
                          <span className="muted-note">
                            {member.sponsorEmail}
                          </span>
                        </>
                      )}
                      {member.relationshipState === "SPONSOR_OUTSIDE_RESULT" && (
                        <span className="muted-note">
                          Sponsor ID: {member.referredById}
                        </span>
                      )}
                      {member.relationshipState === "CYCLE" && (
                        <span className="notice notice-error">
                          Relationship cycle requires review
                        </span>
                      )}
                    </td>
                    <td className="mono-cell">{member.referralCode}</td>
                    <td>{member.verifiedDepositCount}</td>
                    <td>
                      {member.binaryPlacement
                        ? `${member.binaryPlacement.leg} · parent ${member.binaryPlacement.parentUserId} · sponsor ${member.binaryPlacement.sponsorUserId} (inactive data)`
                        : "Not assigned"}
                    </td>
                    <td>{member.createdAt.toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data.possiblyTruncated && (
          <p className="muted-note">
            The view is capped at 2,000 accounts; older sponsor records are
            included first.
          </p>
        )}
        <p className="muted-note">
          Verified-deposit counts include posted, ledger-backed records only.
          They are activity counts, not referral earnings; amounts are not
          displayed.
        </p>
      </section>

      <section aria-labelledby="rule-history-title" className="portal-section">
        <div className="portal-panel">
          <div>
            <span className="section-kicker">Rule governance</span>
            <h2 id="rule-history-title">Version and audit history</h2>
            <p>
              Rule versions, current approval status, proposer, approver,
              decision reasons, and timestamps are available in the versioned
              business-rule register.
            </p>
            <Link className="text-link" href="/admin/rules">
              Review rule versions and audit history
            </Link>
          </div>
        </div>
      </section>

      <div className="pending-rule-note">
        Direct sponsor attribution is not a binary placement. Direct-referral
        rates, eligible bases, ROI volume, matching, caps, re-top-up, rewards,
        and payouts remain unapproved and are not calculated from member data.
      </div>
    </main>
  );
}
