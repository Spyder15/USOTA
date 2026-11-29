import Link from "next/link";
import type { Metadata } from "next";
import { InfoPage } from "@app/ui/info-page";

export const metadata: Metadata = { title: "Contact" };

export default function ContactPage() {
  const supportEmail = process.env.SUPPORT_EMAIL;
  const supportPhone = process.env.SUPPORT_PHONE;

  return (
    <InfoPage
      kicker="Contact"
      title="How can we help?"
      intro="Send a travel or business operations enquiry through the client portal. Contact details are shown here when configured by the company."
    >
      <div className="contact-card-grid">
        <section className="info-service-card">
          <span>TRAVEL & SERVICE ENQUIRIES</span>
          <h2>Use your client portal</h2>
          <p>Submit an enquiry and follow status updates and client-visible messages from your account.</p>
          <Link className="text-link" href="/register?next=%2Fclient%2Frequests%2Fnew">Create an enquiry <span aria-hidden="true">→</span></Link>
        </section>
        <section className="info-service-card">
          <span>CUSTOMER SUPPORT</span>
          <h2>Contact information</h2>
          {supportEmail ? <p>Email: <a href={`mailto:${supportEmail}`}>{supportEmail}</a></p> : <p>Support email is not configured yet.</p>}
          {supportPhone ? <p>Phone: <a href={`tel:${supportPhone}`}>{supportPhone}</a></p> : <p>Phone support details are not configured yet.</p>}
          <p className="small-disclaimer">No address or contact details have been published without company-provided information.</p>
        </section>
      </div>
    </InfoPage>
  );
}
