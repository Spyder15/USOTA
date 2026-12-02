import { and, desc, eq, inArray } from "drizzle-orm";
import { reviewKycSubmission } from "@app/admin/actions";
import { getDb } from "@/db";
import { auditLogs, kycDocuments, kycIdentityDetails, kycSubmissions, users } from "@/db/schema";
import { requireFinancialAdmin } from "@/lib/access";
import { kycRejectionReasons, kycStatusLabel } from "@/lib/kyc-identity";
import { isKycIdentityCollectionEnabled } from "@/server/kyc-identity";
import { PAGE_SIZE, pageOffset, pageResult, parsePage } from "@/lib/pagination";
import { Pagination } from "@app/ui/pagination";

export const dynamic = "force-dynamic";

type AdminKycPageProps = {
  searchParams: Promise<{ updated?: string; error?: string; page?: string }>;
};

export default async function AdminKycPage({
  searchParams,
}: AdminKycPageProps) {
  await requireFinancialAdmin();
  const params = await searchParams;
  const page = parsePage(params.page);
  const submissionRows = await getDb()
    .select({
      id: kycSubmissions.id,
      userId: users.id,
      name: users.name,
      email: users.email,
      status: kycSubmissions.status,
      submittedAt: kycSubmissions.submittedAt,
      reviewNote: kycSubmissions.reviewNote,
      identitySubmissionId: kycIdentityDetails.submissionId,
    })
    .from(kycSubmissions)
    .innerJoin(users, eq(kycSubmissions.userId, users.id))
    .leftJoin(kycIdentityDetails, eq(kycIdentityDetails.submissionId, kycSubmissions.id))
    .orderBy(desc(kycSubmissions.submittedAt), desc(kycSubmissions.id))
    .limit(PAGE_SIZE + 1).offset(pageOffset(page));
  const submissionPage = pageResult(submissionRows);
  const submissions = submissionPage.items;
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
  const history = submissions.length ? await getDb().select({
    id: auditLogs.id, targetId: auditLogs.targetId, actorUserId: auditLogs.actorUserId,
    action: auditLogs.action, createdAt: auditLogs.createdAt, metadata: auditLogs.metadata,
  }).from(auditLogs).where(and(eq(auditLogs.targetType, "kyc_submission"),
    inArray(auditLogs.targetId, submissions.map((submission) => submission.id))))
    .orderBy(desc(auditLogs.createdAt)) : [];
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
          <h1 id="kyc-review-title">KYC status review</h1>
          <p>Identity submissions require independent verification; review alone cannot approve KYC.</p>
        </div>
      </div>
      {params.updated && <p aria-live="polite" className="notice notice-success">Review status updated and audit logged.</p>}
      {params.error && <p aria-live="polite" className="notice notice-error">This review action is not valid for the current submission.</p>}
      {submissions.length === 0 ? (
        <div className="empty-state">
          <strong>No KYC requests on this page</strong>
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
                    <td><span className="state-pill">{kycStatusLabel(submission.status, Boolean(submission.identitySubmissionId))}</span></td>
                    <td>{attachedDocuments.length ? attachedDocuments.map((document) => (
                      <a className="document-link" href={`/api/admin/kyc/documents/${document.id}`} key={document.id}>
                        Download encrypted {document.category.toLowerCase().replaceAll("_", " ")}
                      </a>
                    )) : "No documents"}
                    {submission.identitySubmissionId && isKycIdentityCollectionEnabled() && (
                      <form method="post" action={`/api/admin/kyc/identity/${submission.id}`} target="_blank">
                        <button className="small-button" type="submit">Access identity details (audited)</button>
                      </form>
                    )}</td>
                    <td>
                      {submission.status === "REQUESTED" || submission.status === "UNDER_REVIEW" ? (
                        <form action={reviewKycSubmission} className="review-form">
                          <input name="submissionId" type="hidden" value={submission.id} />
                          <input name="page" type="hidden" value={page} />
                          {submission.status === "REQUESTED" && <button className="small-button" name="status" type="submit" value="UNDER_REVIEW">Mark reviewing</button>}
                          <label>Rejection reason <select name="reason" defaultValue="INCOMPLETE">
                            {Object.entries(kycRejectionReasons).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                          </select></label>
                          <button className="small-button small-button-muted" name="status" type="submit" value="REJECTED">Reject request</button>
                        </form>
                      ) : (
                        <span className="muted-note">{submission.reviewNote ?? "Closed"}</span>
                      )}
                      {history.some((event) => event.targetId === submission.id && event.action.startsWith("KYC_")) && <section className="portal-section">
                        <h2>Review audit history</h2>
                        <div className="table-wrap"><table><thead><tr><th>Submission</th><th>Action</th><th>Actor</th><th>Time (UTC)</th><th>Decision</th></tr></thead>
                          <tbody>{history.filter((event) => event.targetId === submission.id && event.action.startsWith("KYC_")).map((event) =>
                            <tr key={event.id}><td className="mono-cell">{event.targetId}</td><td>{event.action}</td>
                              <td className="mono-cell">{event.actorUserId}</td><td>{event.createdAt.toISOString()}</td>
                              <td>{event.action === "KYC_SUBMISSION_REVIEWED" && event.metadata && typeof event.metadata === "object" && "status" in event.metadata
                                ? `${String(event.metadata.status)}${"reason" in event.metadata && typeof event.metadata.reason === "string" && event.metadata.reason in kycRejectionReasons
                                  ? ` · ${kycRejectionReasons[event.metadata.reason as keyof typeof kycRejectionReasons]}` : ""}` : "—"}</td></tr>)}</tbody>
                        </table></div>
                      </section>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination path="/admin/kyc" name="page" page={page} hasNextPage={submissionPage.hasNextPage} label="kyc-review-title" title="KYC requests" />
      <div className="pending-rule-note">
        Approval is not available here because no KYC provider or verified-document workflow has been approved.
      </div>
    </main>
  );
}
