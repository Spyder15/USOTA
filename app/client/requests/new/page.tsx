import Link from "next/link";
import { TravelRequestForm } from "@app/ui/travel-request-form";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function first(params: SearchParams, key: string, fallback = "") {
  const value = params[key];
  return typeof value === "string" ? value.slice(0, 160) : fallback;
}

export default async function NewTravelRequestPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const tripType = first(params, "tripType");
  const count = tripType === "ONE_WAY" ? 1 : tripType === "MULTI_CITY"
    ? Math.max(2, ...Array.from({ length: 6 }, (_, index) =>
        first(params, `leg${index + 1}Origin`) ||
        first(params, `leg${index + 1}Destination`) ||
        first(params, `leg${index + 1}Date`) ? index + 1 : 0,
      ))
    : 2;
  const initialLegs = Array.from({ length: count }, (_, index) => ({
    origin: first(params, `leg${index + 1}Origin`),
    destination: first(params, `leg${index + 1}Destination`),
    date: first(params, `leg${index + 1}Date`),
  }));
  const errors: Record<string, string> = {
    invalid: "Please review the request details and complete the required fields.",
    "module-disabled": "This service module is not accepting requests.",
  };
  const error = first(params, "error");

  return (
    <main className="portal-main portal-main-narrow">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Travel services</span>
          <h1>Tell us what you need.</h1>
          <p>We’ll create a private request reference so you can follow the conversation.</p>
        </div>
      </div>
      {error && <p aria-live="polite" className="notice notice-error">{errors[error] ?? "The request could not be completed."}</p>}
      <div className="notice notice-info">
        This is an enquiry intake form. Flight inventory, fare quotes, booking,
        ticketing and payments are not connected.
      </div>
      <section className="portal-card request-create-card">
        <TravelRequestForm
          initialCabinClass={first(params, "cabinClass", "ECONOMY")}
          initialLegs={initialLegs}
          initialPassengers={first(params, "passengers", "1")}
          initialServiceType={first(params, "serviceType", "FLIGHT_SEARCH")}
          initialSubject={first(params, "subject")}
          initialTripType={first(params, "tripType", "ROUND_TRIP")}
        />
      </section>
      <Link className="back-link" href="/client">← Back to client portal</Link>
    </main>
  );
}
