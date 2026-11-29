export type FlightLeg = {
  origin: string;
  destination: string;
  date: string;
};

export type FlightSearchQuery = {
  tripType: "ONE_WAY" | "ROUND_TRIP" | "MULTI_CITY";
  legs: FlightLeg[];
  passengers: number;
  cabinClass: "ECONOMY" | "PREMIUM_ECONOMY" | "BUSINESS" | "FIRST";
};

export type FlightProviderResult =
  | { status: "UNCONFIGURED"; message: string }
  | { status: "AVAILABLE"; providerReference: string };

export interface FlightProvider {
  search(query: FlightSearchQuery): Promise<FlightProviderResult>;
}

export const unconfiguredFlightProvider: FlightProvider = {
  async search() {
    return {
      status: "UNCONFIGURED",
      message: "No flight inventory provider or GDS is configured.",
    };
  },
};
