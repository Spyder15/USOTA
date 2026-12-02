import Link from "next/link";
import { getAdminReferralRelationships } from "@/server/admin";
import { requireFinancialAdmin } from "@/lib/access";
import { getPendingReferralAssessments } from "@/server/referral-assessments";
import { formatBaseUnits } from "@/lib/money";
import { pageResult, parsePage } from "@/lib/pagination";
import { Pagination } from "@app/ui/pagination";
import { CursorPagination } from "@app/ui/cursor-pagination";

export const dynamic = "force-dynamic";

export default async function AdminReferralsPage({ searchParams }: {
  searchParams: Promise<{
    assessmentsPage?: string;
    relationshipsCursor?: string;
    relationshipsDirection?: string;
  }>;
}) {
  await requireFinancialAdmin();
  const params = await searchParams;
  const page = parsePage(params.assessmentsPage);
  const relationshipsDirection = params.relationshipsDirection === "previous" ? "previous" : "next";
  const [data, assessmentRows] = await Promise.all([
    getAdminReferralRelationships(params.relationshipsCursor, relationshipsDirection),
    getPendingReferralAssessments(undefined, page),
  ]);
  const assessmentPage = pageResult(assessmentRows);
  const assessments = assessmentPage.items;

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
          <span className="panel-label">Stored placement flag</span>
          <h2>
            {data.binaryTreeSettings?.placementEnabled
              ? "On"
              : "Off"}
          </h2>
        </div>
        <div>
          <span className="panel-label">Stored volume flag</span>
          <h2>
            {data.binaryTreeSettings?.volumeCalculationsEnabled
              ? "On"
              : "Off"}
          </h2>
        </div>
        <p className="muted-note">
          These are stored flags, not evidence that placement or volume
          processing is active. No placement or volume rule is activated here.
        </p>
      </section>

      <section aria-labelledby="referral-assessments-title" className="portal-section">
        <div className="portal-section-heading"><h2 id="referral-assessments-title">Direct referral assessment</h2></div>
        <p>Five percent of the gross verified contribution is shown only as an unapproved calculation. Deposit eligibility, refunds, rounding, cap treatment and payment timing are undecided. These figures are not earned commissions or payable balances. Sponsor attribution shown is current, not a historical snapshot.</p>
        {assessments.length === 0 ? (
          <div className="empty-state"><strong>No posted verified contributions</strong></div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Recorded (UTC)</th><th>Contributor</th><th>Current sponsor</th><th>Contribution</th><th>5% gross assessment (not payable)</th><th>Source references</th></tr></thead>
              <tbody>
                {assessments.map((assessment) => (
                  <tr key={assessment.investmentId}>
                    <td><time dateTime={assessment.createdAt.toISOString()}>{assessment.createdAt.toISOString()}</time></td>
                    <td>{assessment.contributorName}<br /><span className="mono-cell">{assessment.contributorId}</span></td>
                    <td>{assessment.estimate ? <>{assessment.sponsorName}<br /><span className="mono-cell">{assessment.sponsorId}</span></> : "No valid sponsor"}</td>
                    <td>{formatBaseUnits(assessment.principalBaseUnits, assessment.tokenDecimals)} {assessment.assetCode} · {assessment.network}<br /><span className="mono-cell">{assessment.tokenContract}</span></td>
                    <td>
                      {!assessment.estimate ? "Unavailable" : assessment.estimate.exactBaseUnits === null
                        ? "Fractional base unit; rounding undecided"
                        : `${formatBaseUnits(assessment.estimate.exactBaseUnits, assessment.tokenDecimals)} ${assessment.assetCode}`}
                    </td>
                    <td className="mono-cell">Ledger: {assessment.ledgerTransactionId}<br />Deposit: {assessment.depositRecordId}<br />Investment: {assessment.investmentId}<br />Chain: {assessment.transactionHash ?? "Unavailable"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted-note">No commission entries are created.</p>
          </div>
        )}
        <Pagination path="/admin/referrals" name="assessmentsPage" page={page} hasNextPage={assessmentPage.hasNextPage} label="referral-assessments-title" title="Referral assessments" />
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
        <CursorPagination
          path="/admin/referrals"
          cursorName="relationshipsCursor"
          cursor={params.relationshipsCursor}
          directionName="relationshipsDirection"
          direction={relationshipsDirection}
          previousCursor={data.previousCursor}
          nextCursor={data.nextCursor}
          query={page > 1 ? { assessmentsPage: String(page) } : {}}
          title="Sponsor relationships"
        />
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
        eligible bases, ROI volume, matching, caps, re-top-up, rewards,
        and payouts remain unapproved. The 5% gross assessment above is not a posted commission.
      </div>
    </main>
  );
}
