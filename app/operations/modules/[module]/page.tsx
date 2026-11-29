import Link from "next/link";
import { notFound } from "next/navigation";
import { getServiceModule } from "@/modules";

export default async function OperationsModulePage({
  params,
}: {
  params: Promise<{ module: string }>;
}) {
  const { module: key } = await params;
  const serviceModule = getServiceModule(key);
  if (!serviceModule) notFound();
  const isTravel = serviceModule.key === "travel";

  return (
    <main className="portal-main portal-main-narrow">
      <div className="portal-page-heading"><div><span className="section-kicker">Operations module</span><h1>{serviceModule.name}</h1><p>{serviceModule.shortDescription}</p></div><span className={`module-status module-status-${serviceModule.status.toLowerCase()}`}>{serviceModule.status === "ACTIVE" ? "Initial service" : "Coming later"}</span></div>
      <section className="portal-card">
        <p>{serviceModule.publicDescription}</p>
        {isTravel ? (
          <Link className="button button-accent" href="/operations/requests">Open travel request queue</Link>
        ) : (
          <p className="small-disclaimer">This module does not collect case data, accept requests or offer operational services.</p>
        )}
      </section>
    </main>
  );
}
