import { describe, expect, it } from "vitest";
import {
  canManageAccount,
  canApproveBusinessRule,
  canPostFinancialLedger,
  canReviewDeposit,
  canReviewKyc,
  canReviewWithdrawal,
  isAdminRole,
  isOperationsRole,
} from "./authorization";

describe("role and review permissions", () => {
  it("grants admin access only to the server-owned admin role", () => {
    expect(isAdminRole("admin")).toBe(true);
    expect(isAdminRole("user")).toBe(false);
    expect(isAdminRole(undefined)).toBe(false);
    expect(isOperationsRole("operations")).toBe(true);
    expect(isOperationsRole("admin")).toBe(true);
    expect(isOperationsRole("user")).toBe(false);
    expect(canPostFinancialLedger("admin")).toBe(true);
    expect(canPostFinancialLedger("user")).toBe(false);
  });

  it("prevents self-management and changes to admin accounts", () => {
    expect(canManageAccount("admin", "admin-1", "user", "user-1")).toBe(true);
    expect(canManageAccount("admin", "admin-1", "admin", "admin-2")).toBe(false);
    expect(canManageAccount("admin", "admin-1", "user", "admin-1")).toBe(false);
    expect(canManageAccount("user", "user-1", "user", "user-2")).toBe(false);
  });

  it("requires the approval gate and a different administrator for rule approval", () => {
    expect(canApproveBusinessRule("admin-2", "admin-1", true)).toBe(true);
    expect(canApproveBusinessRule("admin-1", "admin-1", true)).toBe(false);
    expect(canApproveBusinessRule("admin-2", "admin-1", false)).toBe(false);
  });

  it("does not allow KYC approval before a verified-document workflow exists", () => {
    expect(canReviewKyc("REQUESTED", "UNDER_REVIEW")).toBe(true);
    expect(canReviewKyc("UNDER_REVIEW", "REJECTED")).toBe(true);
    expect(canReviewKyc("REQUESTED", "APPROVED")).toBe(false);
    expect(canReviewKyc("REJECTED", "UNDER_REVIEW")).toBe(false);
  });

  it("never permits an admin to confirm a deposit or approve/pay a withdrawal", () => {
    expect(canReviewDeposit("PENDING", "UNDER_REVIEW")).toBe(true);
    expect(canReviewDeposit("UNDER_REVIEW", "FAILED")).toBe(true);
    expect(canReviewDeposit("PENDING", "CONFIRMED")).toBe(false);
    expect(canReviewWithdrawal("REQUESTED", "UNDER_REVIEW")).toBe(true);
    expect(canReviewWithdrawal("UNDER_REVIEW", "REJECTED")).toBe(true);
    expect(canReviewWithdrawal("REQUESTED", "APPROVED")).toBe(false);
    expect(canReviewWithdrawal("APPROVED", "PAID")).toBe(false);
  });
});
