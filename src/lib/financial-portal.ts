export function isFinancialPortalEnabled() {
  return process.env.USOTA_FINANCIAL_PORTAL_ENABLED === "true";
}
