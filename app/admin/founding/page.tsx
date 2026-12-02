import Link from "next/link";
import { requireFinancialAdmin } from "@/lib/access";
import { areFoundingAllocationsEnabled, getAdminFoundingApplications } from "@/server/founding-applications";
import { allocateFoundingAction, rejectFoundingAction } from "./actions";

export const dynamic = "force-dynamic";

const messages: Record<string, string> = {
  ALLOCATED: "Founding membership allocated and audited.",
  REJECTED: "Application rejected and audited.",
  NOT_REQUESTED: "The application is no longer awaiting review.",
  KYC_REQUIRED: "A reviewed, approved KYC submission is required.",
  ACCOUNT_INACTIVE: "The applicant account is not active.",
  CONTRIBUTION_REQUIRED: "Confirmed, ledger-posted founding contributions totalling at least 3,000 USDT are required.",
  FULL: "All 100 founding membership slots are allocated.",
  DISABLED: "Founding allocation is disabled.",
  INVALID: "Provide a valid application and a reason of 10 to 500 characters.",
};

export default async function AdminFoundingApplicationsPage({ searchParams }: {
  searchParams: Promise<{ result?: string; page?: string }>;
}) {
  await requireFinancialAdmin();
  const { result, page: pageParam } = await searchParams;
  const parsedPage = pageParam && /^[1-9]\d*$/.test(pageParam) ? Number(pageParam) : 1;
  const page = Number.isSafeInteger(parsedPage) && parsedPage <= 21474836 ? parsedPage : 1;
  const { applications, hasNextPage } = await getAdminFoundingApplications(page);
  const enabled = areFoundingAllocationsEnabled();
  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Administration</span>
          <h1>Founding applications</h1>
          <p>Applications do not reserve places. Allocation requires approved KYC and a verified founding contribution. Applications are shown 100 per page.</p>
        </div>
        {result && messages[result] && <p aria-live="polite" className="notice">{messages[result]}</p>}
        {!enabled && <p className="pending-rule-note">Allocation is disabled. Configure approved verification providers and authorization before enabling financial operations.</p>}
      </div>
      {applications.length === 0 ? (
        <div className="empty-state"><strong>No applications</strong></div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Member</th><th>Email</th><th>Application</th><th>KYC status</th><th>Updated</th><th>Review</th></tr></thead>
            <tbody>
              {applications.map((application) => (
                <tr key={application.id}>
                  <td>{application.name}</td>
                  <td>{application.email}</td>
                  <td>{application.status}{application.slot ? ` · slot ${application.slot}` : ""}</td>
                  <td>{application.kycStatus}</td>
                  <td>{application.updatedAt.toLocaleString()}</td>
                  <td>
                    {application.status === "REQUESTED" && (
                      <form className="review-form">
                        <input type="hidden" name="applicationId" value={application.id} />
                        <input type="hidden" name="page" value={page} />
                        <label>Reason <input name="reason" minLength={10} maxLength={500} required /></label>
                        <button className="button button-outline" formAction={allocateFoundingAction} disabled={!enabled}>Allocate</button>
                        <button className="button button-outline" formAction={rejectFoundingAction}>Reject</button>
                      </form>
                    )}
                    {application.history.length > 0 && <details>
                      <summary>Audit history</summary>
                      {application.history.map((event) => <p key={event.id}>
                        {event.action} · {event.createdAt.toISOString()} · {event.actorUserId}
                        {event.metadata && typeof event.metadata === "object" && "reason" in event.metadata
                          ? ` · ${String(event.metadata.reason)}` : ""}
                      </p>)}
                    </details>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <nav aria-label="Founding application pages" className="portal-actions">
        {page > 1 && <Link href={`/admin/founding?page=${page - 1}`}>Previous page</Link>}
        <span>Page {page}</span>
        {hasNextPage && <Link href={`/admin/founding?page=${page + 1}`}>Next page</Link>}
      </nav>
    </main>
  );
}
