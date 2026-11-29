import { describe, expect, it } from "vitest";
import {
  canTransitionServiceRequest,
  createServiceRequestReference,
  serviceRequestUpdateSchema,
  travelRequestInputSchema,
} from "./service-request";

describe("service request workflow", () => {
  it("allows only explicit request transitions", () => {
    expect(canTransitionServiceRequest("SUBMITTED", "UNDER_REVIEW")).toBe(true);
    expect(canTransitionServiceRequest("COMPLETED", "IN_PROGRESS")).toBe(false);
    expect(canTransitionServiceRequest("CANCELLED", "UNDER_REVIEW")).toBe(false);
  });

  it("validates travel legs and chronological return dates", () => {
    const base = {
      serviceType: "FLIGHT_SEARCH" as const,
      subject: "Business travel itinerary",
      message: "Please help plan my upcoming business trip.",
      tripType: "ROUND_TRIP" as const,
      passengers: 1,
      cabinClass: "ECONOMY" as const,
    };
    expect(
      travelRequestInputSchema.safeParse({
        ...base,
        legs: [
          { origin: "JFK", destination: "LHR", date: "2027-01-10" },
          { origin: "LHR", destination: "JFK", date: "2027-01-09" },
        ],
      }).success,
    ).toBe(false);
    expect(
      travelRequestInputSchema.safeParse({
        ...base,
        legs: [
          { origin: "JFK", destination: "LHR", date: "2027-01-10" },
          { origin: "LHR", destination: "JFK", date: "2027-01-20" },
        ],
      }).success,
    ).toBe(true);
  });

  it("creates a unique reference format without using flight confirmation identifiers", () => {
    expect(
      createServiceRequestReference(
        new Date("2026-11-29T20:00:00.000Z"),
        "12345678-0000-4000-8000-000000000000",
      ),
    ).toBe("FFF-202611-12345678");
  });

  it("accepts Better Auth text identifiers for assigned staff", () => {
    const update = {
      requestId: "12345678-0000-4000-8000-000000000000",
      status: "UNDER_REVIEW",
      clientMessage: "The enquiry is being reviewed.",
    };
    expect(serviceRequestUpdateSchema.safeParse({ ...update, assignedToId: "betterAuthTextIdentifier123" }).success).toBe(true);
    expect(serviceRequestUpdateSchema.safeParse({ ...update, assignedToId: "x".repeat(129) }).success).toBe(false);
  });
});
