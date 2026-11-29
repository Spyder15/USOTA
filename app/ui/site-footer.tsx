import Link from "next/link";
import { BrandMark } from "./brand-mark";

export function SiteFooter() {
  const supportEmail = process.env.SUPPORT_EMAIL;
  const supportPhone = process.env.SUPPORT_PHONE;

  return (
    <footer className="site-footer">
      <div className="footer-main">
        <div className="footer-brand-column">
          <Link aria-label="First Flight Fare home" className="brand" href="/">
            <BrandMark />
            <span className="brand-wordmark">First Flight <strong>Fare</strong></span>
          </Link>
          <p>Travel services and operational support, built around clear communication.</p>
        </div>
        <div className="footer-link-column">
          <strong>Company</strong>
          <Link href="/about">About us</Link>
          <Link href="/corporate">Corporate solutions</Link>
          <Link href="/contact">Contact</Link>
        </div>
        <div className="footer-link-column">
          <strong>Travel services</strong>
          <Link href="/travel">Flight assistance</Link>
          <Link href="/support">Customer support</Link>
          <Link href="/client/requests/new">Submit an enquiry</Link>
        </div>
        <div className="footer-link-column">
          <strong>Information</strong>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms of service</Link>
          {supportEmail ? (
            <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
          ) : (
            <span>Support email to be configured</span>
          )}
          {supportPhone && <a href={`tel:${supportPhone}`}>{supportPhone}</a>}
        </div>
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} First Flight Fare</span>
        <span>
          Travel enquiries only. No live flight inventory, booking or ticket
          issuance is currently connected.
        </span>
      </div>
    </footer>
  );
}
