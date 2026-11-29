import { setOperationsRoleAction } from "@app/operations/actions";
import { requireAdmin } from "@/lib/access";
import { getManageableAccounts } from "@/server/service-requests";

export const dynamic = "force-dynamic";

export default async function OperationsStaffPage({
  searchParams,
}: {
  searchParams: Promise<{ updated?: string; error?: string }>;
}) {
  await requireAdmin();
  const [accounts, query] = await Promise.all([
    getManageableAccounts(),
    searchParams,
  ]);

  return (
    <main className="portal-main portal-main-narrow">
      <div className="portal-page-heading">
        <div><span className="section-kicker">Administrator only</span><h1>Staff access</h1><p>Grant or revoke the operations role for an existing active account. Each change requires a reason and is audited.</p></div>
      </div>
      {query.updated && <p aria-live="polite" className="notice notice-success">Staff access updated.</p>}
      {query.error && <p aria-live="polite" className="notice notice-error">Staff role change failed. Choose an eligible account and provide a reason.</p>}
      {accounts.length === 0 ? <div className="empty-state"><strong>No eligible accounts</strong><span>Accounts become available here after registration.</span></div> : (
        <div className="staff-access-list">
          {accounts.map((account) => (
            <form action={setOperationsRoleAction} className="staff-access-row" key={account.id}>
              <div><strong>{account.name}</strong><span>{account.email}</span></div>
              <input name="userId" type="hidden" value={account.id} />
              <label className="staff-role-select">Role
                <select defaultValue={account.role} name="role">
                  <option value="user">Client</option>
                  <option value="operations">Operations staff</option>
                </select>
              </label>
              <label className="staff-reason">Reason
                <input maxLength={500} minLength={10} name="reason" placeholder="Reason for access change" required />
              </label>
              <button className="small-button" type="submit">Save role</button>
            </form>
          ))}
        </div>
      )}
    </main>
  );
}
