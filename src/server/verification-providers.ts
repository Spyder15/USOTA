import "server-only";

export type DepositVerificationClaim = Readonly<{
  depositRecordId: string;
  transactionReference: string;
  network: string;
}>;

export type DepositVerificationObservation =
  | { status: "PENDING" }
  | { status: "REJECTED" }
  | { status: "CONFIRMED"; evidenceReference: string };

export interface DepositVerificationProvider {
  verifyDeposit(claim: DepositVerificationClaim): Promise<DepositVerificationObservation>;
}

export function getDepositVerificationProvider(): DepositVerificationProvider | null {
  return null;
}

// An adapter alone does not establish authenticated evidence or authorize posting.
export function isDepositVerificationAvailable() {
  return false;
}

// Do not enable until authenticated evidence, reconciliation and authorization are implemented.
export function isDepositEvidenceWorkflowReady() {
  return false;
}

export function isKycVerificationAvailable() {
  return false;
}

// Historical APPROVED statuses alone are not independent verification evidence.
export function isKycEvidenceWorkflowReady() {
  return false;
}
