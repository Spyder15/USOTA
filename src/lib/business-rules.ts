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
    id: "monthly-return-allocation",
    label: "Monthly return allocation",
    value: "No allocation calculated",
    status: "PENDING_CLARIFICATION",
    note: "Returns depend on company performance; calculation, timing, and eligibility are not finalized.",
    sortOrder: 65,
  },
  {
    id: "direct-referral",
    label: "Direct referral income",
    value: "5% stated rate",
    status: "PENDING_CLARIFICATION",
    note: "Eligible deposit amount, payment timing, refunds, and cap treatment are unresolved.",
    sortOrder: 67,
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
    value: "1:1 weaker-leg ROI volume match stated",
    status: "PENDING_CLARIFICATION",
    note: "Direct sponsor is excluded; placement, eligible volume, frequency, carry-forward, and cap treatment need approval.",
    sortOrder: 80,
  },
  {
    id: "crowdfunding-cap",
    label: "Crowdfunding cap",
    value: "3× self-investment stated",
    status: "PENDING_CLARIFICATION",
    note: "Eligible payout categories, treatment of excluded rewards, and cap accounting need approval.",
    sortOrder: 85,
  },
  {
    id: "retop-up",
    label: "Re-top-up eligibility",
    value: "Not enabled",
    status: "PENDING_CLARIFICATION",
    note: "Conditions after reaching the cap and their effect on eligible amounts are unresolved.",
    sortOrder: 87,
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
