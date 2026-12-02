import { afterEach, expect, it, vi } from "vitest";
import { allocateFoundingApplication, areFoundingAllocationsEnabled } from "./founding-applications";
import { areFinancialLedgerWritesEnabled, postConfirmedDeposit } from "./ledger";
import { getDepositVerificationProvider, isDepositEvidenceWorkflowReady, isDepositVerificationAvailable, isKycEvidenceWorkflowReady } from "./verification-providers";

afterEach(() => vi.unstubAllEnvs());

it("keeps live financial writes and founding allocation disabled without integrated providers", async () => {
  vi.stubEnv("FINANCIAL_LEDGER_WRITES_ENABLED", "true");
  vi.stubEnv("FOUNDING_ALLOCATIONS_ENABLED", "true");
  expect(areFinancialLedgerWritesEnabled()).toBe(false);
  expect(areFoundingAllocationsEnabled()).toBe(false);
  expect(getDepositVerificationProvider()).toBeNull();
  expect(isDepositVerificationAvailable()).toBe(false);
  expect(isDepositEvidenceWorkflowReady()).toBe(false);
  expect(isKycEvidenceWorkflowReady()).toBe(false);
  await expect(postConfirmedDeposit({
    depositRecordId: "synthetic", phase: "FOUNDING", actorUserId: "synthetic", reason: "Synthetic gate test",
  })).rejects.toThrow("Financial ledger writes are disabled.");
  await expect(allocateFoundingApplication({
    applicationId: "synthetic", actorUserId: "synthetic", reason: "Synthetic gate test",
  })).resolves.toBe("DISABLED");
});
