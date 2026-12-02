import Link from "next/link";
import { requireFinancialUser } from "@/lib/access";
import { getFoundingApplication } from "@/server/founding-applications";
import { requestFoundingAction, withdrawFoundingAction } from "./actions";

export const dynamic = "force-dynamic";

const messages: Record<string, string> = {
  REQUESTED: "Application recorded. No payment or founding slot was reserved.",
  UNCHANGED: "Your application status has not changed.",
  WITHDRAWN: "Application withdrawn. This action did not initiate a payment.",
  NOT_REQUESTED: "The application is no longer awaiting review.",
};

export default async function FoundingApplicationPage({ searchParams }: {
  searchParams: Promise<{ result?: string }>;
}) {
  const session = await requireFinancialUser();
  const application = await getFoundingApplication(session.user.id);
  const { result } = await searchParams;
  const requested = application?.status === "REQUESTED";
  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Founding program</span>
          <h1>Founding member application</h1>
          <p>Register your interest in the founding program. Membership is limited to 100 founding members with a minimum verified contribution of 3,000 USDT.</p>
        </div>
        {result && messages[result] && <p className="notice" role="status">{messages[result]}</p>}
      </div>
      <section className="portal-panel" aria-label="Application status">
        <div>
          <span className="panel-label">Application status</span>
          <h2>{application?.status === "ALLOCATED" ? `Allocated · slot ${application.slot}` : application?.status === "REJECTED" ? "Rejected" : requested ? "Requested" : application ? "Withdrawn" : "Not requested"}</h2>
          <p>An application does not reserve a place or accept a payment. Membership is allocated only after approved KYC and at least 3,000 USDT in qualifying confirmed contributions are recorded.</p>
          <p>Current KYC record: {(session.user.kycStatus ?? "NOT_SUBMITTED").replaceAll("_", " ")}. Allocation remains unavailable until approved KYC and deposit verification providers are configured.</p>
          <p><Link href="/dashboard/kyc">View KYC status</Link> · <Link href="/dashboard/investments">View recorded contributions</Link></p>
        </div>
        {requested ? (
          <form action={withdrawFoundingAction}>
            <button className="button button-outline" type="submit">Withdraw application</button>
          </form>
        ) : (!application || application.status === "WITHDRAWN") ? (
          <form action={requestFoundingAction}>
            <button className="button button-primary" type="submit">Request consideration</button>
          </form>
        ) : null}
      </section>
    </main>
  );
}
