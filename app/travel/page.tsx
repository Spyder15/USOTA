import Link from "next/link";
import type { Metadata } from "next";
import { InfoPage } from "@app/ui/info-page";

export const metadata: Metadata = { title: "Travel Services" };

const services = [
  ["Flight assistance", "Submit an itinerary enquiry for review. Fare search, booking, ticketing and payment are not currently connected."],
  ["Corporate travel", "Share business travel requirements through a private client request. Account-level policy configuration is not currently available."],
  ["Group travel", "Describe the group size, route and dates in a service enquiry. No group fare or availability is displayed."],
  ["Itinerary assistance", "Ask the travel services team about itinerary coordination or travel details."],
  ["Booking changes and cancellations", "Send an enquiry about an existing booking. This service does not access airline reservations; provide only the details needed for a response."],
  ["Travel desk support", "Track your enquiry and add information in the client portal. Support contact details are shown when configured."],
];

export default function TravelPage() {
  return (
    <InfoPage
      kicker="Initial service vertical"
      title="Travel support, with clear next steps."
      intro="Travel Services is the first operational module planned for First Flight Fare. At this stage, it accepts client enquiries and provides request tracking—not live inventory or ticketing."
    >
      <div className="info-service-grid">
        {services.map(([title, detail], index) => (
          <article className="info-service-card" key={title}>
            <span>0{index + 1}</span><h2>{title}</h2><p>{detail}</p>
          </article>
        ))}
      </div>
      <div className="info-callout">
        <div><h2>Start a travel enquiry</h2><p>Share your route or service need. You’ll receive a unique request reference in the client portal.</p></div>
        <Link className="button button-accent" href="/register?next=%2Fclient%2Frequests%2Fnew">Create a request</Link>
      </div>
    </InfoPage>
  );
}
