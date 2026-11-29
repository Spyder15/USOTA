import Link from "next/link";
import { FlightSearchForm } from "@app/ui/flight-search-form";
import { SiteFooter } from "@app/ui/site-footer";
import { SiteHeader } from "@app/ui/site-header";
import { serviceModules } from "@/modules";

const travelServices = [
  {
    number: "01",
    title: "Flight booking assistance",
    description:
      "Share your route and preferences. Our team can review your enquiry and follow up with next steps. No live fare search is currently connected.",
    icon: "↗",
  },
  {
    number: "02",
    title: "Corporate travel requests",
    description:
      "A central place for business travel requirements and coordination enquiries.",
    icon: "▤",
  },
  {
    number: "03",
    title: "Group travel enquiries",
    description:
      "Send group itinerary requirements for review by the travel services team.",
    icon: "◎",
  },
  {
    number: "04",
    title: "Itinerary support",
    description:
      "Request help organizing itinerary details or ask about a booking change or cancellation.",
    icon: "⌁",
  },
];

const steps = [
  ["01", "Tell us what you need", "Submit an enquiry with your travel details."],
  ["02", "We review your request", "Follow its status in your private client portal."],
  ["03", "We communicate next steps", "An operator records updates for you to review."],
];

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main>
        <section className="hero-section">
          <div className="hero-inner">
            <div className="hero-copy">
              <span className="eyebrow"><span className="eyebrow-dot" />Travel services · Operations support</span>
              <h1>Travel plans, handled with <em>care.</em></h1>
              <p>
                First Flight Fare is building a travel-services and operations
                support business. Start with a clear travel enquiry; our team
                will keep the next steps organized.
              </p>
              <div className="hero-actions">
                <a className="button button-accent" href="#flight-search">
                  Plan a trip <span aria-hidden="true">↓</span>
                </a>
                <Link className="text-link" href="/corporate">
                  Business solutions <span aria-hidden="true">→</span>
                </Link>
              </div>
              <div className="hero-assurance">
                <span aria-hidden="true" className="assurance-icon">i</span>
                Enquiries only — no live fares or confirmed bookings.
              </div>
            </div>
            <div aria-label="Illustration of an aircraft crossing a route map" className="hero-visual" role="img">
              <div className="visual-sky">
                <div className="visual-sun" />
                <div className="route-line" />
                <div className="route-dot route-dot-start" />
                <div className="route-dot route-dot-end" />
                <div className="flight-card">
                  <span className="flight-card-kicker">YOUR JOURNEY</span>
                  <div className="flight-card-route">
                    <strong>Plan</strong>
                    <span className="route-plane" aria-hidden="true">✈</span>
                    <strong>With us</strong>
                  </div>
                  <span className="flight-card-caption">Travel assistance, one clear request at a time</span>
                </div>
                <div className="visual-coordinate coordinate-top">SERVICE · 01</div>
                <div className="visual-coordinate coordinate-bottom">TRAVEL DESK / ONLINE</div>
                <div className="visual-window-glint" />
              </div>
              <div className="visual-footer">
                <span>Thoughtful travel support</span>
                <span>01 — 05</span>
              </div>
            </div>
          </div>
          <div className="hero-bottom-line">
            <span>FIRST FLIGHT FARE</span>
            <span>TRAVEL BPO · SERVICE ENQUIRIES · CLIENT OPERATIONS</span>
          </div>
        </section>

        <section aria-labelledby="search-title" className="search-section" id="flight-search">
          <div className="section-heading search-heading">
            <div>
              <span className="section-kicker">Start with your itinerary</span>
              <h2 id="search-title">Where can we help you go?</h2>
            </div>
            <p>Tell us the details. We’ll treat it as a travel-service enquiry, not a live fare search.</p>
          </div>
          <FlightSearchForm />
        </section>

        <section aria-labelledby="services-title" className="services-section" id="travel-services">
          <div className="section-heading">
            <div>
              <span className="section-kicker">Travel services</span>
              <h2 id="services-title">Support for the details in between.</h2>
            </div>
            <Link className="text-link" href="/travel">Explore travel services <span aria-hidden="true">→</span></Link>
          </div>
          <div className="service-grid">
            {travelServices.map((service) => (
              <article className="service-card" key={service.number}>
                <span className="service-number">{service.number}</span>
                <span aria-hidden="true" className="service-icon">{service.icon}</span>
                <h3>{service.title}</h3>
                <p>{service.description}</p>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="process-title" className="process-section">
          <div className="process-intro">
            <span className="section-kicker">A straightforward process</span>
            <h2 id="process-title">Clear updates. No guesswork.</h2>
            <p>
              Every request has a reference and a status. You can add information
              and read client-visible updates in your portal.
            </p>
            <Link className="button button-light" href="/register">Create a client account <span aria-hidden="true">→</span></Link>
          </div>
          <div className="process-steps">
            {steps.map(([number, title, detail]) => (
              <article className="process-step" key={number}>
                <span>{number}</span>
                <div><h3>{title}</h3><p>{detail}</p></div>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="bpo-title" className="bpo-section" id="corporate-solutions">
          <div className="bpo-copy">
            <span className="section-kicker">Beyond travel</span>
            <h2 id="bpo-title">Building a broader operations partner.</h2>
            <p>
              First Flight Fare is designed as a multi-service business process
              outsourcing platform. Travel services are the first focus.
              Additional verticals remain future modules until their operating
              requirements and safeguards are ready.
            </p>
            <Link className="button button-dark" href="/corporate">Discuss an operations enquiry <span aria-hidden="true">→</span></Link>
          </div>
          <div className="module-list">
            {serviceModules.map((module, index) => (
              <div className={`module-row${module.status !== "ACTIVE" ? " module-inactive" : ""}`} key={module.key}>
                <span className="module-index">0{index + 1}</span>
                <div><strong>{module.name}</strong><span>{module.shortDescription}</span></div>
                <span className={`module-status module-status-${module.status.toLowerCase()}`}>
                  {module.status === "ACTIVE" ? "Initial service" : "Coming later"}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="faq-title" className="faq-section" id="support">
          <div className="section-heading">
            <div><span className="section-kicker">Helpful to know</span><h2 id="faq-title">Before you send a request.</h2></div>
            <Link className="text-link" href="/support">Visit customer support <span aria-hidden="true">→</span></Link>
          </div>
          <div className="faq-grid">
            <article><h3>Are flight prices live?</h3><p>No. A flight API or GDS is not connected. The form collects an enquiry only; it does not search inventory or show fares.</p></article>
            <article><h3>Is my trip booked after I submit?</h3><p>No. Submission creates a request reference. It is not a reservation, confirmed booking, ticket or payment.</p></article>
            <article><h3>How do I follow up?</h3><p>Sign in to your client portal to view status updates and send additional information for your request.</p></article>
            <article><h3>How can I reach support?</h3><p>Use the contact details on our support page when configured. You can also create an account to submit and track a service enquiry.</p></article>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
