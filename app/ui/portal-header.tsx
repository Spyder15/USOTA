import Link from "next/link";
import { BrandMark } from "./brand-mark";
import { SignOutButton } from "./sign-out-button";
import { isFinancialPortalEnabled } from "@/lib/financial-portal";

type PortalHeaderProps = {
  name: string;
  area: "client" | "operations";
  role?: string | null;
};

export function PortalHeader({ name, area, role }: PortalHeaderProps) {
  const operations = area === "operations";
  return (
    <header className="portal-header">
      <Link aria-label="First Flight Fare home" className="brand" href="/">
        <BrandMark />
        <span className="brand-wordmark">First Flight <strong>Fare</strong></span>
      </Link>
      <nav aria-label={operations ? "Operations navigation" : "Client navigation"} className="portal-nav">
        {operations ? (
          <>
            <Link href="/operations">Overview</Link>
            <Link href="/operations/requests">Requests</Link>
            <Link href="/operations/clients">Clients</Link>
            <Link href="/operations/modules/travel">Travel service</Link>
            {role === "admin" && <Link href="/operations/staff">Staff access</Link>}
            {role === "admin" && isFinancialPortalEnabled() && <Link href="/admin">USOTA admin</Link>}
          </>
        ) : (
          <>
            <Link href="/client">Overview</Link>
            <Link href="/client/requests">My requests</Link>
            <Link href="/client/profile">Profile</Link>
            <Link href="/client/services">Services</Link>
            {isFinancialPortalEnabled() && <Link href="/dashboard">USOTA account</Link>}
          </>
        )}
      </nav>
      <div className="portal-header-actions">
        <span className="portal-identity">{operations ? (role === "admin" ? "Administrator" : "Operations") : name}</span>
        <SignOutButton />
      </div>
    </header>
  );
}
