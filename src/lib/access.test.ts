import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APIError } from "better-auth/api";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/lib/auth", () => ({
  getAuth: () => ({ api: { getSession } }),
}));

import {
  requireAdmin,
  requireFinancialAdmin,
  requireFinancialUser,
  requireOperationsUser,
  requireUser,
} from "./access";

afterEach(() => vi.unstubAllEnvs());

describe("suspended account access", () => {
  beforeEach(() => {
    getSession.mockReset();
  });

  describe("financial portal access", () => {
    beforeEach(() => getSession.mockReset());

    it.each([
      [requireFinancialUser, "/client"],
      [requireFinancialAdmin, "/operations"],
    ] as const)("redirects when the portal is disabled before looking up a session", async (guard, path) => {
      vi.stubEnv("USOTA_FINANCIAL_PORTAL_ENABLED", "");
      await expect(guard()).rejects.toThrow(`redirect:${path}`);
      expect(getSession).not.toHaveBeenCalled();
    });

    it("requires authentication and an active account for member pages", async () => {
      vi.stubEnv("USOTA_FINANCIAL_PORTAL_ENABLED", "true");
      getSession.mockResolvedValue(null);
      await expect(requireFinancialUser()).rejects.toThrow("redirect:/login");
      getSession.mockResolvedValue({ user: { accountStatus: "SUSPENDED" } });
      await expect(requireFinancialUser()).rejects.toThrow("redirect:/account-suspended");
      const session = { user: { accountStatus: "ACTIVE", role: "user" } };
      getSession.mockResolvedValue(session);
      await expect(requireFinancialUser()).resolves.toBe(session);
    });

    it("requires an admin role and verified MFA for financial administration", async () => {
      vi.stubEnv("USOTA_FINANCIAL_PORTAL_ENABLED", "true");
      const session = {
        user: { accountStatus: "ACTIVE", role: "user", twoFactorEnabled: false },
        session: { mfaVerified: false },
      };
      getSession.mockResolvedValue(session);
      await expect(requireFinancialAdmin()).rejects.toThrow("redirect:/forbidden");
      session.user.role = "admin";
      await expect(requireFinancialAdmin()).rejects.toThrow("redirect:/mfa/setup");
      session.user.twoFactorEnabled = true;
      await expect(requireFinancialAdmin()).rejects.toThrow("redirect:/mfa/verify");
      session.session.mfaVerified = true;
      await expect(requireFinancialAdmin()).resolves.toBe(session);
    });
  });

  it.each([requireUser, requireAdmin, requireOperationsUser])(
    "redirects a suspended account even with a verified staff session",
    async (requireAccess) => {
      getSession.mockResolvedValue({
        user: { accountStatus: "SUSPENDED", role: "admin", twoFactorEnabled: true },
        session: { mfaVerified: true },
      });

      await expect(requireAccess()).rejects.toThrow("redirect:/account-suspended");
    },
  );

  it("redirects when the auth session lookup rejects a suspended session", async () => {
    getSession.mockRejectedValue(new APIError("FORBIDDEN", { code: "ACCOUNT_SUSPENDED" }));
    await expect(requireUser()).rejects.toThrow("redirect:/account-suspended");
  });

  it("does not hide unrelated authentication failures", async () => {
    getSession.mockRejectedValue(new Error("database unavailable"));
    await expect(requireUser()).rejects.toThrow("database unavailable");
  });

  it.each([requireAdmin, requireOperationsUser])(
    "requires enrollment and a verified MFA session for privileged access",
    async (requireAccess) => {
      getSession.mockResolvedValue({
        user: { accountStatus: "ACTIVE", role: "admin", twoFactorEnabled: false },
        session: { mfaVerified: false },
      });
      await expect(requireAccess()).rejects.toThrow("redirect:/mfa/setup");

      getSession.mockResolvedValue({
        user: { accountStatus: "ACTIVE", role: "admin", twoFactorEnabled: true },
        session: { mfaVerified: false },
      });
      await expect(requireAccess()).rejects.toThrow("redirect:/mfa/verify");
    },
  );
});
