import type { Metadata } from "next";
import { InfoPage } from "@app/ui/info-page";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <InfoPage kicker="Privacy information" title="Your information and this service." intro="This page describes the current application behavior. A final jurisdiction-specific privacy notice and retention schedule have not been approved.">
      <section className="info-prose">
        <h2>Information used by the platform</h2>
        <p>Account registration collects a name, email address, password and contact number. Passwords are handled by the authentication system; contact numbers are encrypted by the application. Travel enquiries and client-visible messages are stored with the account that submitted them. Operations staff may see records needed to respond.</p>
        <h2>Access and request history</h2>
        <p>Clients can view only their own requests and public-facing updates. Authorized operations staff can review assigned service records and add internal notes; internal notes are not shown in the client portal. Administrative access changes and case actions are audited.</p>
        <h2>Documents, payments and external providers</h2>
        <p>Travel documents are not requested or collected through the current travel enquiry workflow. No flight inventory, GDS, booking, ticketing or payment provider is integrated. Avoid submitting passport information, payment credentials or other sensitive data in free-text fields.</p>
        <h2>Retention and contact</h2>
        <p>A data-retention schedule, request for access/deletion process, controller details and applicable jurisdiction-specific notices have not yet been supplied. Please contact the configured support address if available; otherwise contact details remain to be published.</p>
      </section>
    </InfoPage>
  );
}
