import { eq, desc } from "drizzle-orm";
import { getDb } from "@/db";
import { kycSubmissions } from "@/db/schema";
import { submitKycRequest } from "@app/admin/actions";
import { requireUser } from "@/lib/access";
import { KycDocumentUpload } from "./document-upload";

export const dynamic = "force-dynamic";

type KycPageProps = {
  searchParams: Promise<{ submitted?: string; error?: string }>;
};

export default async function KycPage({ searchParams }: KycPageProps) {
  const session = await requireUser();
  const params = await searchParams;
  const submissions = await getDb()
    .select({
      id: kycSubmissions.id,
      status: kycSubmissions.status,
      submittedAt: kycSubmissions.submittedAt,
      reviewNote: kycSubmissions.reviewNote,
    })
    .from(kycSubmissions)
    .where(eq(kycSubmissions.userId, session.user.id))
    .orderBy(desc(kycSubmissions.submittedAt))
    .limit(10);
  const hasOpenRequest = submissions.some(
    (submission) =>
      submission.status === "REQUESTED" || submission.status === "UNDER_REVIEW",
  );
  const openSubmission = submissions.find(
    (submission) =>
      submission.status === "REQUESTED" || submission.status === "UNDER_REVIEW",
  );
  const documentsEnabled =
    process.env.KYC_DOCUMENTS_ENABLED === "true" &&
    process.env.KYC_PRIVACY_APPROVED === "true" &&
    process.env.KYC_COMPLIANCE_APPROVED === "true";

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Identity verification</span>
          <h1>KYC status</h1>
          <p>Passport and identity document collection is not enabled.</p>
        </div>
      </div>

      {params.submitted && (
        <p aria-live="polite" className="notice notice-success">
          Your KYC review request has been recorded. No identity document was collected.
        </p>
      )}
      {params.error && (
        <p aria-live="polite" className="notice notice-error">
          {params.error === "existing"
            ? "An open KYC request already exists."
            : "This KYC request cannot be submitted."}
        </p>
      )}

      <section className="portal-panel kyc-panel">
        <div>
          <span className="panel-label">Current status</span>
          <h2>{(session.user.kycStatus ?? "NOT_SUBMITTED").replaceAll("_", " ")}</h2>
          <p>
            You may request a review record. Document uploads remain disabled
            until a provider and privacy/compliance requirements are approved.
            Do not send passport numbers or identity files by email or support
            channels.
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
                    <td><span className="state-pill">{submission.status}</span></td>
                    <td>{submission.reviewNote ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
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
