import { requireFinancialUser } from "@/lib/access";
import { getMemberBinaryTeam } from "@/server/member-team";
import { CursorPagination } from "@app/ui/cursor-pagination";

export const dynamic = "force-dynamic";

export default async function MemberTeamPage({ searchParams }: {
  searchParams: Promise<{ cursor?: string; direction?: string }>;
}) {
  const session = await requireFinancialUser();
  const params = await searchParams;
  const direction = params.direction === "previous" ? "previous" : "next";
  const team = await getMemberBinaryTeam(session.user.id, undefined, params.cursor, direction);
  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Member area</span>
          <h1>Binary team</h1>
          <p>Only recorded placements are shown. Sponsor links do not automatically create placements or earnings.</p>
        </div>
      </div>
      <section id="placements">
      {team.members.length === 0 ? (
        <div className="empty-state"><strong>{params.cursor ? "No placements on this page" : "No recorded placements below your account"}</strong><span>There are no placements to show.</span></div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Member</th><th>Parent</th><th>Position</th><th>Your leg</th><th>Level</th></tr></thead>
            <tbody>
              {team.members.map((member) => (
                <tr key={member.id}>
                  <td>{member.name}</td>
                  <td>{member.depth === 1 ? "You" : member.parentName}</td>
                  <td>{member.leg}</td>
                  <td>{member.rootLeg}</td>
                  <td>{member.depth}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted-note">The view is limited to 50 levels.</p>
      <CursorPagination
        path="/dashboard/team"
        cursor={params.cursor}
        direction={direction}
        previousCursor={team.previousCursor}
        nextCursor={team.nextCursor}
        title="Binary team"
      />
      </section>
    </main>
  );
}
