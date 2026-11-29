"use client";

import { useState } from "react";
import { createTravelRequestAction } from "@app/client/actions";

type FormLeg = { origin: string; destination: string; date: string };
type Props = {
  initialServiceType?: string;
  initialTripType?: string;
  initialPassengers?: string;
  initialCabinClass?: string;
  initialSubject?: string;
  initialLegs?: FormLeg[];
};

const serviceOptions = [
  ["FLIGHT_SEARCH", "Flight booking assistance enquiry"],
  ["CORPORATE_TRAVEL", "Corporate travel request"],
  ["GROUP_TRAVEL", "Group travel enquiry"],
  ["ITINERARY_ASSISTANCE", "Itinerary assistance"],
  ["BOOKING_MODIFICATION", "Booking modification enquiry"],
  ["CANCELLATION", "Cancellation enquiry"],
  ["BUSINESS_OPERATIONS", "Business operations enquiry"],
];

export function TravelRequestForm({
  initialServiceType = "FLIGHT_SEARCH",
  initialTripType = "ROUND_TRIP",
  initialPassengers = "1",
  initialCabinClass = "ECONOMY",
  initialSubject = "",
  initialLegs = [{ origin: "", destination: "", date: "" }, { origin: "", destination: "", date: "" }],
}: Props) {
  const [serviceType, setServiceType] = useState(initialServiceType);
  const [tripType, setTripType] = useState(initialTripType);
  const [legs, setLegs] = useState(initialLegs);
  const flightRequest = serviceType === "FLIGHT_SEARCH";
  const activeLegCount = tripType === "ONE_WAY" ? 1 : tripType === "ROUND_TRIP" ? 2 : legs.length;

  function updateLeg(index: number, field: keyof FormLeg, value: string) {
    setLegs((current) =>
      current.map((leg, position) =>
        position === index ? { ...leg, [field]: value } : leg,
      ),
    );
  }

  return (
    <form action={createTravelRequestAction} className="portal-form request-form">
      <label>
        Request type
        <select
          name="serviceType"
          onChange={(event) => setServiceType(event.target.value)}
          value={serviceType}
        >
          {serviceOptions.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <label>
        Subject
        <input
          defaultValue={initialSubject}
          maxLength={160}
          minLength={3}
          name="subject"
          placeholder="A short summary of what you need"
          required
        />
      </label>

      {flightRequest && (
        <fieldset className="request-fieldset">
          <legend>Trip details</legend>
          <div className="form-grid">
            <label>
              Trip type
              <select
                name="tripType"
                onChange={(event) => setTripType(event.target.value)}
                value={tripType}
              >
                <option value="ONE_WAY">One way</option>
                <option value="ROUND_TRIP">Round trip</option>
                <option value="MULTI_CITY">Multi-city</option>
              </select>
            </label>
            <label>
              Passengers
              <select defaultValue={initialPassengers} name="passengers">
                {Array.from({ length: 9 }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    {index + 1}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Cabin class
              <select defaultValue={initialCabinClass} name="cabinClass">
                <option value="ECONOMY">Economy</option>
                <option value="PREMIUM_ECONOMY">Premium economy</option>
                <option value="BUSINESS">Business</option>
                <option value="FIRST">First</option>
              </select>
            </label>
          </div>
          <input name="legsJson" type="hidden" value={JSON.stringify(legs.slice(0, activeLegCount))} />
          <div className="form-grid request-legs">
            {legs.slice(0, activeLegCount).map((leg, index) => (
              <div className="request-leg" key={index}>
                {tripType === "MULTI_CITY" && <strong>Flight {index + 1}</strong>}
                <label>
                  Origin
                  <input
                    maxLength={100}
                    onChange={(event) => updateLeg(index, "origin", event.target.value)}
                    required
                    value={leg.origin}
                  />
                </label>
                <label>
                  Destination
                  <input
                    maxLength={100}
                    onChange={(event) => updateLeg(index, "destination", event.target.value)}
                    required
                    value={leg.destination}
                  />
                </label>
                <label>
                  {tripType === "ROUND_TRIP" && index === 1 ? "Return date" : "Travel date"}
                  <input
                    onChange={(event) => updateLeg(index, "date", event.target.value)}
                    required
                    type="date"
                    value={leg.date}
                  />
                </label>
              </div>
            ))}
          </div>
          {tripType === "MULTI_CITY" && legs.length < 6 && (
            <button
              className="text-button"
              onClick={() => setLegs((current) => [...current, { origin: "", destination: "", date: "" }])}
              type="button"
            >
              + Add another flight
            </button>
          )}
        </fieldset>
      )}

      <label>
        What would you like help with?
        <textarea
          maxLength={4000}
          minLength={10}
          name="message"
          placeholder="Share preferences or any relevant details. Avoid sending payment or sensitive identity information."
          required
          rows={5}
        />
      </label>
      <div className="form-disclaimer">
        This creates an enquiry only. It is not a booking, fare quote, ticket,
        payment request or confirmation.
      </div>
      <button className="button button-accent" type="submit">Submit travel enquiry</button>
    </form>
  );
}
