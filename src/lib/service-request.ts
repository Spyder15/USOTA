import { z } from "zod";

export const serviceRequestStatuses = [
  "SUBMITTED",
  "UNDER_REVIEW",
  "AWAITING_CLIENT_INFORMATION",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const;

export type ServiceRequestStatus = (typeof serviceRequestStatuses)[number];

const allowedTransitions: Record<
  ServiceRequestStatus,
  readonly ServiceRequestStatus[]
> = {
  SUBMITTED: ["UNDER_REVIEW", "CANCELLED"],
  UNDER_REVIEW: [
    "AWAITING_CLIENT_INFORMATION",
    "IN_PROGRESS",
    "COMPLETED",
    "CANCELLED",
  ],
  AWAITING_CLIENT_INFORMATION: ["UNDER_REVIEW", "IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["AWAITING_CLIENT_INFORMATION", "COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransitionServiceRequest(
  current: ServiceRequestStatus,
  next: ServiceRequestStatus,
) {
  return allowedTransitions[current].includes(next);
}

export function getAllowedServiceRequestTransitions(
  current: ServiceRequestStatus,
) {
  return allowedTransitions[current];
}

const legSchema = z.object({
  origin: z.string().trim().min(2).max(100),
  destination: z.string().trim().min(2).max(100),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const travelRequestInputSchema = z
  .object({
    serviceType: z.enum([
      "FLIGHT_SEARCH",
      "CORPORATE_TRAVEL",
      "GROUP_TRAVEL",
      "ITINERARY_ASSISTANCE",
      "BOOKING_MODIFICATION",
      "CANCELLATION",
      "BUSINESS_OPERATIONS",
    ]),
    subject: z.string().trim().min(3).max(160),
    message: z.string().trim().min(10).max(4000),
    tripType: z.enum(["ONE_WAY", "ROUND_TRIP", "MULTI_CITY"]).optional(),
    passengers: z.coerce.number().int().min(1).max(9).optional(),
    cabinClass: z
      .enum(["ECONOMY", "PREMIUM_ECONOMY", "BUSINESS", "FIRST"])
      .optional(),
    legs: z.array(legSchema).max(6).optional(),
  })
  .superRefine((request, context) => {
    if (request.serviceType !== "FLIGHT_SEARCH") return;
    const legs = request.legs ?? [];
    if (!request.tripType || !request.passengers || !request.cabinClass) {
      context.addIssue({
        code: "custom",
        message: "Complete the trip type, passenger count and cabin class.",
      });
    }
    const minimumLegs =
      request.tripType === "ONE_WAY" ? 1 : 2;
    if (
      legs.length < minimumLegs ||
      (request.tripType !== "MULTI_CITY" &&
        legs.length > (request.tripType === "ROUND_TRIP" ? 2 : 1))
    ) {
      context.addIssue({
        code: "custom",
        message: "Provide the required flight route and dates.",
      });
    }
    for (const [index, leg] of legs.entries()) {
      if (leg.origin.toLowerCase() === leg.destination.toLowerCase()) {
        context.addIssue({
          code: "custom",
          path: ["legs", index, "destination"],
          message: "Origin and destination must be different.",
        });
      }
      const date = new Date(`${leg.date}T00:00:00Z`);
      if (
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== leg.date ||
        leg.date < new Date().toISOString().slice(0, 10)
      ) {
        context.addIssue({
          code: "custom",
          path: ["legs", index, "date"],
          message: "Enter a valid date that is today or later.",
        });
      }
    }
    if (
      request.tripType === "ROUND_TRIP" &&
      legs[0] &&
      legs[1] &&
      legs[1].date < legs[0].date
    ) {
      context.addIssue({
        code: "custom",
        path: ["legs", 1, "date"],
        message: "Return date must be on or after departure.",
      });
    }
  });

export const serviceRequestUpdateSchema = z.object({
  requestId: z.string().uuid(),
  status: z.enum(serviceRequestStatuses),
  clientMessage: z.string().trim().min(10).max(4000),
  assignedToId: z.string().uuid().optional().or(z.literal("")),
  outcome: z.string().trim().max(4000).optional(),
});

export function createServiceRequestReference(
  now: Date,
  id: string,
) {
  return `FFF-${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}-${id.replaceAll("-", "").slice(0, 8).toUpperCase()}`;
}
