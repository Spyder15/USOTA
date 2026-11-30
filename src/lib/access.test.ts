import { beforeEach, describe, expect, it, vi } from "vitest";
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

import { requireAdmin, requireOperationsUser, requireUser } from "./access";

describe("suspended account access", () => {
  beforeEach(() => {
    getSession.mockReset();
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
