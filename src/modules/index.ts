export type ServiceModule = {
  key: string;
  name: string;
  shortDescription: string;
  status: "ACTIVE" | "COMING_SOON" | "DISABLED";
  publicDescription: string;
};

export const serviceModules: ServiceModule[] = [
  {
    key: "travel",
    name: "Travel Services",
    shortDescription: "Flight enquiries and business travel request handling.",
    status: "ACTIVE",
    publicDescription:
      "Travel request intake is available. Flight inventory, booking and ticketing are not integrated.",
  },
  {
    key: "medical-billing",
    name: "Medical Billing BPO",
    shortDescription: "A future operations module.",
    status: "DISABLED",
    publicDescription:
      "Coming later. This module is disabled; no medical or billing data is collected.",
  },
  {
    key: "logistics",
    name: "Logistics BPO",
    shortDescription: "A future operations module.",
    status: "COMING_SOON",
    publicDescription:
      "Planned for a later phase. No logistics workflows are currently available.",
  },
  {
    key: "legal-process-outsourcing",
    name: "Legal Process Outsourcing",
    shortDescription: "A future operations module.",
    status: "DISABLED",
    publicDescription:
      "Coming later. This module is disabled until requirements and access controls are approved.",
  },
  {
    key: "audit-process-outsourcing",
    name: "Audit Process Outsourcing",
    shortDescription: "A future operations module.",
    status: "DISABLED",
    publicDescription:
      "Coming later. This module is disabled until requirements and access controls are approved.",
  },
];

export function getServiceModule(key: string) {
  return serviceModules.find((module) => module.key === key) ?? null;
}
