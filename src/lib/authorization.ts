export function isAdminRole(role: string | null | undefined): boolean {
  return role === "admin";
}

export function canManageAccount(
  actorRole: string | null | undefined,
  actorId: string,
  targetRole: string | null | undefined,
  targetId: string,
): boolean {
  return isAdminRole(actorRole) && targetRole === "user" && actorId !== targetId;
}

export function canReviewKyc(
  current: string,
  next: string,
): boolean {
  return (
    (current === "REQUESTED" || current === "UNDER_REVIEW") &&
    (next === "UNDER_REVIEW" || next === "REJECTED")
  );
}

export function canReviewDeposit(
  current: string,
  next: string,
): boolean {
  if (current === "PENDING" && next === "UNDER_REVIEW") {
    return true;
  }
  return (
    (current === "PENDING" || current === "UNDER_REVIEW") &&
    next === "FAILED"
  );
}

export function canReviewWithdrawal(
  current: string,
  next: string,
): boolean {
  if (current === "REQUESTED" && next === "UNDER_REVIEW") {
    return true;
  }
  return (
    (current === "REQUESTED" || current === "UNDER_REVIEW") &&
    next === "REJECTED"
  );
}
