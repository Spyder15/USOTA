"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type TripType = "ONE_WAY" | "ROUND_TRIP" | "MULTI_CITY";

type FlightLeg = {
  origin: string;
  destination: string;
  date: string;
};

function localDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function FlightSearchForm() {
  const router = useRouter();
  const [tripType, setTripType] = useState<TripType>("ROUND_TRIP");
  const [legs, setLegs] = useState<FlightLeg[]>([
    { origin: "", destination: "", date: "" },
    { origin: "", destination: "", date: "" },
  ]);
  const [passengers, setPassengers] = useState("1");
  const [cabinClass, setCabinClass] = useState("ECONOMY");
  const [error, setError] = useState("");

  const visibleLegs =
    tripType === "ONE_WAY" ? 1 : tripType === "ROUND_TRIP" ? 2 : legs.length;

  function updateLeg(index: number, field: keyof FlightLeg, value: string) {
    setLegs((current) =>
      current.map((leg, position) =>
        position === index ? { ...leg, [field]: value } : leg,
      ),
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const activeLegs = legs.slice(0, visibleLegs);
    for (const [index, leg] of activeLegs.entries()) {
      if (leg.origin.trim().length < 2 || leg.destination.trim().length < 2 || !leg.date) {
        setError(`Enter cities or airports with at least two characters and a date for flight ${index + 1}.`);
        return;
      }
      if (leg.origin.trim().toLowerCase() === leg.destination.trim().toLowerCase()) {
        setError("Origin and destination must be different.");
        return;
      }
      if (leg.date < localDateString(new Date())) {
        setError("Choose a travel date that is today or later.");
        return;
      }
    }
    if (
      tripType === "ROUND_TRIP" &&
      activeLegs[1]!.date < activeLegs[0]!.date
    ) {
      setError("Return date must be on or after departure.");
      return;
    }

    setError("");
    const params = new URLSearchParams({
      serviceType: "FLIGHT_SEARCH",
      tripType,
      passengers,
      cabinClass,
      subject: "Flight assistance request",
      ...Object.fromEntries(
        activeLegs.flatMap((leg, index) => [
          [`leg${index + 1}Origin`, leg.origin.trim()],
          [`leg${index + 1}Destination`, leg.destination.trim()],
          [`leg${index + 1}Date`, leg.date],
        ]),
      ),
    });
    const next = `/client/requests/new?${params.toString()}`;
    router.push(`/register?next=${encodeURIComponent(next)}`);
  }

  return (
    <form className="flight-search-form" noValidate onSubmit={submit}>
      <div aria-label="Trip type" className="trip-tabs" role="group">
        {([
          ["ROUND_TRIP", "Round trip"],
          ["ONE_WAY", "One way"],
          ["MULTI_CITY", "Multi-city"],
        ] as const).map(([value, label]) => (
          <button
            aria-pressed={tripType === value}
            className={tripType === value ? "trip-tab active" : "trip-tab"}
            key={value}
            onClick={() => setTripType(value)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flight-legs">
        {Array.from({ length: visibleLegs }, (_, index) => (
          <fieldset className="flight-leg" key={index}>
            {tripType === "MULTI_CITY" && (
              <legend>Flight {index + 1}</legend>
            )}
            <label>
              <span>{index === 0 ? "From" : "From · leg " + (index + 1)}</span>
              <input
                autoComplete="off"
                maxLength={100}
                onChange={(event) => updateLeg(index, "origin", event.target.value)}
                placeholder="City or airport"
                required
                value={legs[index]?.origin ?? ""}
              />
            </label>
            <label>
              <span>To</span>
              <input
                autoComplete="off"
                maxLength={100}
                onChange={(event) => updateLeg(index, "destination", event.target.value)}
                placeholder="City or airport"
                required
                value={legs[index]?.destination ?? ""}
              />
            </label>
            <label>
              <span>{tripType === "ROUND_TRIP" && index === 1 ? "Return" : "Date"}</span>
              <input
                min={localDateString(new Date())}
                onChange={(event) => updateLeg(index, "date", event.target.value)}
                required
                type="date"
                value={legs[index]?.date ?? ""}
              />
            </label>
          </fieldset>
        ))}
      </div>
      {tripType === "MULTI_CITY" && legs.length < 4 && (
        <button
          className="add-leg-button"
          onClick={() =>
            setLegs((current) => [...current, { origin: "", destination: "", date: "" }])
          }
          type="button"
        >
          + Add another flight
        </button>
      )}

      <div className="flight-search-bottom">
        <label>
          <span>Passengers</span>
          <select onChange={(event) => setPassengers(event.target.value)} value={passengers}>
            {Array.from({ length: 9 }, (_, index) => (
              <option key={index + 1} value={index + 1}>
                {index + 1} {index === 0 ? "passenger" : "passengers"}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Cabin class</span>
          <select onChange={(event) => setCabinClass(event.target.value)} value={cabinClass}>
            <option value="ECONOMY">Economy</option>
            <option value="PREMIUM_ECONOMY">Premium economy</option>
            <option value="BUSINESS">Business</option>
            <option value="FIRST">First</option>
          </select>
        </label>
        <button className="button button-accent flight-submit" type="submit">
          Request travel assistance <span aria-hidden="true">→</span>
        </button>
      </div>
      {error && <p aria-live="polite" className="form-message form-error">{error}</p>}
      <p className="flight-search-disclaimer">
        Enquiry only — flight availability and fares are not searched or
        displayed. A request is not a booking or ticket.
      </p>
    </form>
  );
}
