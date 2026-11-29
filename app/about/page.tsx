import type { Metadata } from "next";
import { InfoPage } from "@app/ui/info-page";

export const metadata: Metadata = { title: "About Us" };

export default function AboutPage() {
  return (
    <InfoPage
      kicker="About First Flight Fare"
      title="A new service platform, starting with travel."
      intro="First Flight Fare is building a business process outsourcing and operations-services platform. The initial focus is a transparent travel-enquiry and request-management experience."
    >
      <section className="info-prose">
        <h2>Our direction</h2>
        <p>
          The platform is designed around shared client accounts, service
          requests, staff operations, communication history and audit trails.
          Travel services are the first module. Additional verticals will be
          introduced only after their service scope and requirements are defined.
        </p>
        <p>
          We do not publish customer counts, client logos, certifications,
          partnerships or service-level claims because none have been supplied
          for publication.
        </p>
      </section>
      <section className="info-prose">
        <h2>Current service limits</h2>
        <p>
          Flight search does not connect to airline or GDS inventory. The
          platform cannot quote live fares, create reservations, issue tickets
          or collect payment. Submitted travel details are service enquiries
          and are not booking confirmations.
        </p>
      </section>
    </InfoPage>
  );
}
