import { notFound } from "next/navigation";
import { getServiceModule } from "@/modules";

export default async function ClientServiceModulePage({
  params,
}: {
  params: Promise<{ module: string }>;
}) {
  const { module: key } = await params;
  const serviceModule = getServiceModule(key);
  if (!serviceModule) notFound();

  return (
    <main className="portal-main portal-main-narrow">
      <div className="portal-page-heading"><div><span className="section-kicker">Service module</span><h1>{serviceModule.name}</h1><p>{serviceModule.shortDescription}</p></div></div>
      <section className="portal-card">
        <span className={`module-status module-status-${serviceModule.status.toLowerCase()}`}>{serviceModule.status === "ACTIVE" ? "Initial service" : "Coming later"}</span>
        <p>{serviceModule.publicDescription}</p>
        {serviceModule.status !== "ACTIVE" && <p className="small-disclaimer">This module does not accept requests or collect case data.</p>}
      </section>
    </main>
  );
}
