import type { Metadata } from "next";
import { InfoPage } from "@app/ui/info-page";

export const metadata: Metadata = { title: "Terms of Service" };

export default function TermsPage() {
  return (
    <InfoPage kicker="Service information" title="What an enquiry does—and does not do." intro="Final terms of service have not been approved. This information describes the current platform limits and is not a substitute for final legal terms.">
      <section className="info-prose">
        <h2>Enquiries are not bookings</h2>
        <p>Submitting a request creates a service enquiry and reference only. It does not create a contract, reservation, fare quote, passenger name record, ticket, payment or confirmed booking. No live airline or GDS inventory is displayed.</p>
        <h2>Service availability</h2>
        <p>Travel support is in development. Additional modules shown on the site are planned or disabled and do not accept operational requests. Submission does not guarantee that a service will be available or completed by a particular time.</p>
        <h2>Client information</h2>
        <p>Provide accurate information needed for your enquiry. Do not send payment credentials, passport details or other sensitive information through free-text forms. A final privacy notice, dispute process, governing-law terms and company details remain to be supplied.</p>
        <h2>Support and changes</h2>
        <p>Messages and status updates recorded in the portal describe the current service-request workflow; they do not amend any separate airline or travel-provider booking. Contact details will be published when configured.</p>
      </section>
    </InfoPage>
  );
}
