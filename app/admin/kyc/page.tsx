import { desc, eq, inArray } from "drizzle-orm";
import { reviewKycSubmission } from "@app/admin/actions";
import { getDb } from "@/db";
import { kycDocuments, kycSubmissions, users } from "@/db/schema";

export const dynamic = "force-dynamic";

type AdminKycPageProps = {
  searchParams: Promise<{ updated?: string; error?: string }>;
};

export default async function AdminKycPage({
  searchParams,
}: AdminKycPageProps) {
  const params = await searchParams;
  const submissions = await getDb()
    .select({
      id: kycSubmissions.id,
      userId: users.id,
      name: users.name,
      email: users.email,
      status: kycSubmissions.status,
      submittedAt: kycSubmissions.submittedAt,
      reviewNote: kycSubmissions.reviewNote,
    })
    .from(kycSubmissions)
    .innerJoin(users, eq(kycSubmissions.userId, users.id))
    .orderBy(desc(kycSubmissions.submittedAt))
    .limit(100);
  const documents = submissions.length
    ? await getDb()
        .select({
          id: kycDocuments.id,
          submissionId: kycDocuments.submissionId,
          category: kycDocuments.category,
        })
        .from(kycDocuments)
        .where(inArray(
          kycDocuments.submissionId,
          submissions.map((submission) => submission.id),
        ))
    : [];
  const documentsBySubmission = new Map<string, typeof documents>();
  for (const document of documents) {
    const list = documentsBySubmission.get(document.submissionId) ?? [];
    list.push(document);
    documentsBySubmission.set(document.submissionId, list);
  }

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Administration</span>
          <h1>KYC status review</h1>
          <p>Passport and identity document collection remains disabled pending approval.</p>
        </div>
      </div>
      {params.updated && <p aria-live="polite" className="notice notice-success">Review status updated and audit logged.</p>}
      {params.error && <p aria-live="polite" className="notice notice-error">This review action is not valid for the current submission.</p>}
      {submissions.length === 0 ? (
        <div className="empty-state">
          <strong>No KYC requests</strong>
          <span>User-submitted review requests will appear here. Documents are not collected by default.</span>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>User</th><th>Submitted</th><th>Status</th><th>Documents</th><th>Review</th></tr>
            </thead>
            <tbody>
              {submissions.map((submission) => {
                const attachedDocuments = documentsBySubmission.get(submission.id) ?? [];
                return (
                  <tr key={submission.id}>
                    <td><strong>{submission.name}</strong><br /><span className="muted-note">{submission.email}</span></td>
                    <td>{submission.submittedAt.toLocaleDateString()}</td>
                    <td><span className="state-pill">{submission.status}</span></td>
                    <td>{attachedDocuments.length ? attachedDocuments.map((document) => (
                      <a className="document-link" href={`/api/admin/kyc/documents/${document.id}`} key={document.id}>
                        Download encrypted {document.category.toLowerCase().replaceAll("_", " ")}
                      </a>
                    )) : "No documents"}</td>
                    <td>
                      {submission.status === "REQUESTED" || submission.status === "UNDER_REVIEW" ? (
                        <form action={reviewKycSubmission} className="review-form">
                          <input name="submissionId" type="hidden" value={submission.id} />
                          <button className="small-button" name="status" type="submit" value="UNDER_REVIEW">Mark reviewing</button>
                          <button className="small-button small-button-muted" name="status" type="submit" value="REJECTED">Reject request</button>
                        </form>
                      ) : (
                        <span className="muted-note">{submission.reviewNote ?? "Closed"}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="pending-rule-note">
        Approval is not available here because no KYC provider or verified-document workflow has been approved.
      </div>
    </main>
  );
}
