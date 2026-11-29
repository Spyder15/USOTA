import Link from "next/link";
import { SignOutButton } from "./sign-out-button";

type PortalHeaderProps = {
  name: string;
  admin?: boolean;
};

export function PortalHeader({ name, admin = false }: PortalHeaderProps) {
  return (
    <header className="portal-header">
      <Link className="brand" href="/">
        <span className="brand-mark">U</span>
        <span>USOTA</span>
      </Link>
      <nav aria-label={admin ? "Admin navigation" : "Account navigation"} className="portal-nav">
        {admin ? (
          <>
            <Link href="/admin">Overview</Link>
            <Link href="/admin/users">Users</Link>
            <Link href="/admin/kyc">KYC</Link>
            <Link href="/admin/records">Records</Link>
            <Link href="/admin/deposits">Deposit simulation</Link>
            <Link href="/admin/ledger">Ledger & audit</Link>
            <Link href="/admin/referrals">Referral tree</Link>
            <Link href="/admin/rules">Business rules</Link>
            <Link href="/admin/rules/simulator">Rule simulator</Link>
          </>
        ) : (
          <>
            <Link href="/dashboard">Overview</Link>
            <Link href="/dashboard/investments">Investments</Link>
            <Link href="/dashboard/deposits">Deposits</Link>
            <Link href="/dashboard/activity">Activity</Link>
            <Link href="/dashboard/referrals">Referrals</Link>
            <Link href="/dashboard/kyc">KYC</Link>
          </>
        )}
      </nav>
      <div className="portal-header-actions">
        <span className="portal-identity">
          {admin ? "Admin" : name}
        </span>
        <SignOutButton />
      </div>
    </header>
  );
}
