import { and, eq, desc, gt, lt, or, asc } from "drizzle-orm";
import { getDb } from "@/db";
import { kycIdentityDetails, kycSubmissions } from "@/db/schema";
import { submitKycRequest } from "@app/admin/actions";
import { requireFinancialUser } from "@/lib/access";
import { KycDocumentUpload } from "./document-upload";
import { isKycIdentityCollectionEnabled } from "@/server/kyc-identity";
import { kycStatusLabel } from "@/lib/kyc-identity";
import { submitKycIdentityAction } from "./actions";
import { cursorPageResult, PAGE_SIZE, parseCursor } from "@/lib/pagination";
import { CursorPagination } from "@app/ui/cursor-pagination";

export const dynamic = "force-dynamic";

type KycPageProps = {
  searchParams: Promise<{ submitted?: string; identity?: string; error?: string; cursor?: string; direction?: string }>;
};

export default async function KycPage({ searchParams }: KycPageProps) {
  const session = await requireFinancialUser();
  const params = await searchParams;
  const db = getDb();
  const cursor = parseCursor(params.cursor);
  const direction = params.direction === "previous" ? "previous" : "next";
  const filters = [eq(kycSubmissions.userId, session.user.id)];
  if (cursor) filters.push(or(
    direction === "next"
      ? lt(kycSubmissions.submittedAt, cursor.createdAt)
      : gt(kycSubmissions.submittedAt, cursor.createdAt),
    and(
      eq(kycSubmissions.submittedAt, cursor.createdAt),
      direction === "next" ? lt(kycSubmissions.id, cursor.id) : gt(kycSubmissions.id, cursor.id),
    ),
  )!);
  const [submissionRows, currentRows, openRows] = await Promise.all([
    db.select({
      id: kycSubmissions.id,
      createdAt: kycSubmissions.submittedAt,
      status: kycSubmissions.status,
      submittedAt: kycSubmissions.submittedAt,
      reviewNote: kycSubmissions.reviewNote,
      identitySubmissionId: kycIdentityDetails.submissionId,
    })
    .from(kycSubmissions)
    .leftJoin(kycIdentityDetails, eq(kycIdentityDetails.submissionId, kycSubmissions.id))
    .where(and(...filters))
    .orderBy(
      direction === "previous" ? asc(kycSubmissions.submittedAt) : desc(kycSubmissions.submittedAt),
      direction === "previous" ? asc(kycSubmissions.id) : desc(kycSubmissions.id),
    )
    .limit(PAGE_SIZE + 1),
    db.select({
      id: kycSubmissions.id,
      status: kycSubmissions.status,
      identitySubmissionId: kycIdentityDetails.submissionId,
    })
      .from(kycSubmissions)
      .leftJoin(kycIdentityDetails, eq(kycIdentityDetails.submissionId, kycSubmissions.id))
      .where(eq(kycSubmissions.userId, session.user.id))
      .orderBy(desc(kycSubmissions.submittedAt), desc(kycSubmissions.id))
      .limit(1),
    db.select({
      id: kycSubmissions.id,
      status: kycSubmissions.status,
      identitySubmissionId: kycIdentityDetails.submissionId,
    })
      .from(kycSubmissions)
      .leftJoin(kycIdentityDetails, eq(kycIdentityDetails.submissionId, kycSubmissions.id))
      .where(and(
        eq(kycSubmissions.userId, session.user.id),
        or(
          eq(kycSubmissions.status, "REQUESTED"),
          eq(kycSubmissions.status, "UNDER_REVIEW"),
        ),
      ))
      .limit(1),
  ]);
  const submissionPage = cursorPageResult(submissionRows, direction, Boolean(cursor));
  const submissions = submissionPage.items;
  const currentSubmission = currentRows[0];
  const openSubmission = openRows[0];
  const hasOpenRequest = Boolean(openSubmission);
  const documentsEnabled =
    process.env.KYC_DOCUMENTS_ENABLED === "true" &&
    process.env.KYC_PRIVACY_APPROVED === "true" &&
    process.env.KYC_COMPLIANCE_APPROVED === "true";
  const identityEnabled = isKycIdentityCollectionEnabled();
  const needsIdentity = !openSubmission?.identitySubmissionId && session.user.kycStatus !== "APPROVED";

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Identity verification</span>
          <h1>KYC status</h1>
          <p>Identity details are not proof of verification. No approval is automatic.</p>
        </div>
      </div>

      {params.submitted && (
        <p aria-live="polite" className="notice notice-success">
          Your KYC review request has been recorded. No identity document was collected.
        </p>
      )}
      {params.identity && <p aria-live="polite" className="notice notice-success">Identity details submitted securely; verification is pending.</p>}
      {params.error && (
        <p aria-live="polite" className="notice notice-error">
          {params.error === "existing"
            ? "An open KYC request already exists."
            : params.error === "invalid" ? "Enter a valid name, email, international contact number and passport number."
            : params.error === "disabled" ? "Identity collection is unavailable pending privacy and compliance approval."
            : params.error === "duplicate" ? "Identity details have already been submitted for this request."
            : "This KYC request cannot be submitted."}
        </p>
      )}

      <section className="portal-panel kyc-panel">
        <div>
          <span className="panel-label">Current status</span>
          <h2>{kycStatusLabel(currentSubmission?.status ?? session.user.kycStatus ?? "NOT_SUBMITTED", Boolean(currentSubmission?.identitySubmissionId))}</h2>
          <p>
            Verification requires an approved process. Do not send passport numbers
            or identity files by email or support channels.
          </p>
        </div>
        {!hasOpenRequest && session.user.kycStatus !== "APPROVED" && (
          <form action={submitKycRequest}>
            <button className="button button-primary" type="submit">
              Request KYC review
            </button>
          </form>
        )}
      </section>

      {needsIdentity && (
        <section className="portal-section" aria-labelledby="identity-details-title">
          <div className="portal-section-heading"><h2 id="identity-details-title">Identity details</h2></div>
          {!identityEnabled ? <p className="pending-rule-note">Identity collection is unavailable until privacy, compliance and encrypted storage are configured.</p> :
            <form action={submitKycIdentityAction} className="portal-form">
              <label>Full name <input name="fullName" autoComplete="name" minLength={2} maxLength={120} required /></label>
              <label>Email address <input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
              <label>Contact number <input name="phone" type="tel" autoComplete="tel" maxLength={24} required /></label>
              <label>Passport number <input name="passportNumber" autoComplete="off" maxLength={64} required /></label>
              <p className="field-note">Details are encrypted and available only to authorized reviewers. Submission is not verification.</p>
              <button className="button button-primary" type="submit">Submit identity details</button>
            </form>}
        </section>
      )}

      <section aria-labelledby="kyc-history-title" className="portal-section">
        <div className="portal-section-heading">
          <div>
            <span className="section-kicker">History</span>
            <h2 id="kyc-history-title">Review requests</h2>
          </div>
        </div>
        {submissions.length === 0 ? (
          <div className="empty-state">
            <strong>No KYC requests</strong>
            <span>Request a review to create a status record. It does not submit identity documents.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Submitted</th><th>Status</th><th>Review note</th></tr>
              </thead>
              <tbody>
                {submissions.map((submission) => (
                  <tr key={submission.id}>
                    <td>{submission.submittedAt.toLocaleDateString()}</td>
                    <td><span className="state-pill">{kycStatusLabel(submission.status, Boolean(submission.identitySubmissionId))}</span></td>
                    <td>{submission.reviewNote ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <CursorPagination
          path="/dashboard/kyc"
          cursor={params.cursor}
          direction={direction}
          previousCursor={submissionPage.previousCursor}
          nextCursor={submissionPage.nextCursor}
          title="KYC review requests"
        />
      </section>
      {openSubmission && (
        <section aria-label="KYC document upload" className="portal-section">
          <KycDocumentUpload
            enabled={documentsEnabled}
            submissionId={openSubmission.id}
          />
        </section>
      )}
    </main>
  );
}
