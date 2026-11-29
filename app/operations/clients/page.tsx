import Link from "next/link";
import { getOperationsClients } from "@/server/service-requests";

export const dynamic = "force-dynamic";

export default async function OperationsClientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.slice(0, 100) : "";
  const clients = await getOperationsClients(query);

  return (
    <main className="portal-main">
      <div className="portal-page-heading"><div><span className="section-kicker">Travel operations</span><h1>Client accounts</h1><p>Access is restricted to administrators and authorized operations staff. Open only records needed to handle a service request.</p></div></div>
      <form className="search-form" method="get">
        <label>Search clients<input defaultValue={query} maxLength={100} name="q" placeholder="Name or email address" /></label>
        <button className="button button-dark button-small" type="submit">Search</button>
      </form>
      {clients.length === 0 ? <div className="empty-state"><strong>No client accounts found</strong><span>Try a different search term.</span></div> : (
        <div className="table-wrap">
          <table><thead><tr><th>Client</th><th>Status</th><th>Requests</th><th>Joined</th><th /></tr></thead>
            <tbody>{clients.map((client) => (
              <tr key={client.id}>
                <td><strong>{client.name}</strong><br /><span className="muted-note">{client.email}</span></td>
                <td>{client.accountStatus}</td>
                <td>{client.requestCount}</td>
                <td>{client.createdAt.toLocaleDateString()}</td>
                <td><Link className="small-button" href={`/operations/clients/${client.id}`}>Open profile</Link></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {clients.length === 200 && <p className="muted-note">Showing up to 200 most recently created client accounts.</p>}
    </main>
  );
}
