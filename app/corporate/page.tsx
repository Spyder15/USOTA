import Link from "next/link";
import type { Metadata } from "next";
import { InfoPage } from "@app/ui/info-page";
import { serviceModules } from "@/modules";

export const metadata: Metadata = { title: "Corporate Solutions" };

export default function CorporatePage() {
  return (
    <InfoPage
      kicker="Business process outsourcing"
      title="Building an operations partner for the work behind the work."
      intro="First Flight Fare is being developed as a multi-vertical BPO company. Travel services are the first focus; other service lines remain planned or disabled."
    >
      <section className="info-prose">
        <h2>Start a conversation</h2>
        <p>
          Businesses can submit an operations enquiry describing the service
          need, intended scope and preferred next steps. This intake does not
          create a service agreement, quote or delivery commitment.
        </p>
        <Link className="button button-dark" href="/register?next=%2Fclient%2Frequests%2Fnew%3FserviceType%3DBUSINESS_OPERATIONS%26subject%3DBusiness%2520operations%2520enquiry">
          Send a business enquiry <span aria-hidden="true">→</span>
        </Link>
      </section>
      <section className="info-prose">
        <h2>Service modules</h2>
        <div className="info-service-grid">
          {serviceModules.map((module) => (
            <article className="info-service-card" key={module.key}>
              <span>{module.status === "ACTIVE" ? "Initial vertical" : "Future module"}</span>
              <h3>{module.name}</h3>
              <p>{module.publicDescription}</p>
            </article>
          ))}
        </div>
      </section>
    </InfoPage>
  );
}
