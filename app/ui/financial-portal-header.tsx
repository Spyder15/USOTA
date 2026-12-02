import Link from "next/link";
import { SignOutButton } from "./sign-out-button";

export function FinancialPortalHeader({
  area, name, role,
}: {
  area: "member" | "admin";
  name: string;
  role?: string | null;
}) {
  return (
    <header className="portal-header">
      <Link className="brand" href="/dashboard">USOTA</Link>
      <nav aria-label={area === "admin" ? "USOTA admin navigation" : "USOTA member navigation"} className="portal-nav">
        {area === "admin" ? (
          <>
            <Link href="/admin">Overview</Link>
            <Link href="/admin/users">Users</Link>
            <Link href="/admin/founding">Founding</Link>
            <Link href="/admin/kyc">KYC</Link>
            <Link href="/admin/records">Transactions</Link>
            <Link href="/admin/deposits">Simulation</Link>
            <Link href="/admin/ledger">Ledger</Link>
            <Link href="/admin/monthly-roi">Monthly ROI</Link>
            <Link href="/admin/referrals">Referrals</Link>
            <Link href="/admin/rules">Rules</Link>
          </>
        ) : (
          <>
            <Link href="/dashboard">Overview</Link>
            <Link href="/dashboard/investments">Contributions</Link>
            <Link href="/dashboard/founding">Founding</Link>
            <Link href="/dashboard/activity">History</Link>
            <Link href="/dashboard/referrals">Referrals</Link>
            <Link href="/dashboard/team">Binary team</Link>
            <Link href="/dashboard/kyc">KYC</Link>
            <Link href="/dashboard/deposits">Deposit simulation</Link>
            {role === "admin" && <Link href="/admin">Admin</Link>}
          </>
        )}
        <Link href="/client">Travel portal</Link>
      </nav>
      <div className="portal-header-actions">
        <span className="portal-identity">{name}</span>
        <SignOutButton />
      </div>
    </header>
  );
}
