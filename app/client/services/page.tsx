import Link from "next/link";
import { serviceModules } from "@/modules";

export default function ClientServicesPage() {
  return (
    <main className="portal-main">
      <div className="portal-page-heading"><div><span className="section-kicker">Service directory</span><h1>Services</h1><p>Travel Services is the initial available request module. Other service lines are planned or disabled.</p></div></div>
      <div className="service-grid client-service-grid">
        {serviceModules.map((module) => (
          <article className="service-card" key={module.key}>
            <span className={`module-status module-status-${module.status.toLowerCase()}`}>{module.status === "ACTIVE" ? "Available" : "Coming later"}</span>
            <h2>{module.name}</h2><p>{module.publicDescription}</p>
            {module.status === "ACTIVE" && <Link className="text-link" href="/client/requests/new">Create a travel enquiry <span aria-hidden="true">→</span></Link>}
          </article>
        ))}
      </div>
    </main>
  );
}
