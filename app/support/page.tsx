import Link from "next/link";
import type { Metadata } from "next";
import { InfoPage } from "@app/ui/info-page";

export const metadata: Metadata = { title: "Customer Support" };

const answers = [
  ["Does flight search show live availability?", "No. There is no flight inventory provider or GDS connected. Flight details are collected as a request for assistance only."],
  ["Will I receive a booking or ticket after submitting?", "No. Submission creates an enquiry reference, not a reservation, PNR, ticket, fare quote or payment."],
  ["How do I check a request?", "Sign in to the client portal, open My requests, and select the request reference. Client-visible updates appear in its history."],
  ["Can I add more details?", "Open an active request and add a message. Avoid including payment credentials, passport details or other sensitive information."],
  ["How do I ask about a booking change?", "Submit a booking modification or cancellation enquiry. The platform does not connect to airline reservation systems, so an enquiry does not itself change a booking."],
];

export default function SupportPage() {
  const email = process.env.SUPPORT_EMAIL;
  const phone = process.env.SUPPORT_PHONE;
  return (
    <InfoPage kicker="Customer support" title="Straight answers, clear request history." intro="Find out what happens after you send an enquiry, and how to follow its progress.">
      <div className="faq-page-list">
        {answers.map(([question, answer]) => <article key={question}><h2>{question}</h2><p>{answer}</p></article>)}
      </div>
      <div className="info-callout">
        <div><h2>Need help with a request?</h2><p>{email ? <>Email <a href={`mailto:${email}`}>{email}</a>.</> : "Support email is not configured yet."} {phone && <>Call <a href={`tel:${phone}`}>{phone}</a>.</>}</p></div>
        <Link className="button button-dark" href="/login">Sign in to your portal</Link>
      </div>
    </InfoPage>
  );
}
