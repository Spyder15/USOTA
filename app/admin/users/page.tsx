import { setUserAccountStatus } from "@app/admin/actions";
import { getAdminUsers } from "@/server/admin";
import { requireFinancialAdmin } from "@/lib/access";
import { pageResult, parsePage } from "@/lib/pagination";
import { Pagination } from "@app/ui/pagination";

export const dynamic = "force-dynamic";

type AdminUsersPageProps = {
  searchParams: Promise<{
    q?: string;
    updated?: string;
    error?: string;
    page?: string;
  }>;
};

function ActionNotice({
  updated,
  error,
}: {
  updated?: string;
  error?: string;
}) {
  if (updated) {
    return <p aria-live="polite" className="notice notice-success">Account status updated and audit logged.</p>;
  }
  if (!error) {
    return null;
  }
  const message =
    error === "self"
      ? "You cannot suspend your own account."
      : error === "not-found"
        ? "That standard user account was not found or cannot be changed."
        : "The requested account update was invalid.";
  return <p aria-live="polite" className="notice notice-error">{message}</p>;
}

export default async function AdminUsersPage({
  searchParams,
}: AdminUsersPageProps) {
  await requireFinancialAdmin();
  const params = await searchParams;
  const page = parsePage(params.page);
  const search = (params.q ?? "").trim().slice(0, 100);
  const userPage = pageResult(await getAdminUsers(search, page));
  const users = userPage.items;

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Administration</span>
          <h1 id="admin-users-title">User management</h1>
          <p>Only standard-user account status can be changed here; admin roles are protected.</p>
        </div>
      </div>
      <ActionNotice error={params.error} updated={params.updated} />
      <form className="search-form" method="get">
        <label htmlFor="user-search">Search by email</label>
        <input id="user-search" maxLength={100} name="q" defaultValue={params.q ?? ""} />
        <button className="button button-outline" type="submit">Search</button>
      </form>
      {users.length === 0 ? (
        <div className="empty-state">
          <strong>No matching users</strong>
          <span>Registered accounts will appear here. Synthetic seed accounts are marked in setup docs.</span>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>User</th><th>Role</th><th>Account</th><th>KYC</th><th>Joined</th><th>Action</th></tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td><strong>{user.name}</strong><br /><span className="muted-note">{user.email}</span></td>
                  <td>{user.role}</td>
                  <td><span className="state-pill">{user.accountStatus}</span></td>
                  <td><span className="state-pill">{user.kycStatus}</span></td>
                  <td>{user.createdAt.toLocaleDateString()}</td>
                  <td>
                    {user.role === "user" ? (
                      <form action={setUserAccountStatus} className="inline-action">
                        <input name="userId" type="hidden" value={user.id} />
                        <input name="page" type="hidden" value={page} />
                        <input name="q" type="hidden" value={search} />
                        <input
                          name="status"
                          type="hidden"
                          value={user.accountStatus === "ACTIVE" ? "SUSPENDED" : "ACTIVE"}
                        />
                        <button className="small-button" type="submit">
                          {user.accountStatus === "ACTIVE" ? "Suspend" : "Restore"}
                        </button>
                      </form>
                    ) : (
                      <span className="muted-note">Protected</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination path="/admin/users" name="page" page={page} hasNextPage={userPage.hasNextPage} label="admin-users-title" title="Users" query={{ q: search }} />
    </main>
  );
}
