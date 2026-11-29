export type RuleStatus =
  | "CONFIRMED"
  | "PENDING_CLARIFICATION"
  | "DISABLED_PENDING_APPROVAL";

export type BusinessRule = {
  id: string;
  label: string;
  value: string;
  status: RuleStatus;
  note?: string;
  sortOrder: number;
};

export const seedBusinessRules: BusinessRule[] = [
  {
    id: "founding-target",
    label: "Founding-member target",
    value: "100 members",
    status: "CONFIRMED",
    sortOrder: 10,
  },
  {
    id: "founding-contribution",
    label: "Founding contribution minimum",
    value: "$3,000 USDT",
    status: "CONFIRMED",
    sortOrder: 20,
  },
  {
    id: "founding-revenue-share",
    label: "Founding-member revenue participation",
    value: "5% stated participation",
    status: "PENDING_CLARIFICATION",
    note: "Allocation formula, duration, and replacement terms are not defined.",
    sortOrder: 30,
  },
  {
    id: "founding-withdrawal",
    label: "Six-month withdrawal condition",
    value: "Terms pending",
    status: "PENDING_CLARIFICATION",
    note: "Eligibility, timing, and any refund process require confirmation.",
    sortOrder: 40,
  },
  {
    id: "crowdfunding-range",
    label: "Crowdfunding deposit range",
    value: "$500–$5,000 USDT",
    status: "PENDING_CLARIFICATION",
    note: "It is not confirmed whether the maximum applies per deposit or per user.",
    sortOrder: 50,
  },
  {
    id: "crowdfunding-target",
    label: "Stated crowdfunding target",
    value: "2× over 20 months",
    status: "PENDING_CLARIFICATION",
    note: "Meaning, payout basis, and timing are unresolved; this is not guaranteed.",
    sortOrder: 60,
  },
  {
    id: "blockchain",
    label: "USDT network and token contract",
    value: "Not selected",
    status: "PENDING_CLARIFICATION",
    sortOrder: 70,
  },
  {
    id: "binary-income",
    label: "Binary income rules",
    value: "Not enabled",
    status: "PENDING_CLARIFICATION",
    note: "Placement, eligible volume, payout frequency, carry-forward, and caps need approval.",
    sortOrder: 80,
  },
  {
    id: "rewards",
    label: "Rewards module",
    value: "Disabled",
    status: "DISABLED_PENDING_APPROVAL",
    sortOrder: 90,
  },
  {
    id: "builder-fund",
    label: "Active Builder Fund",
    value: "Disabled",
    status: "DISABLED_PENDING_APPROVAL",
    sortOrder: 100,
  },
];
