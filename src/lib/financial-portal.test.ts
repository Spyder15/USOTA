import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FinancialPortalHeader } from "@app/ui/financial-portal-header";
import { PortalHeader } from "@app/ui/portal-header";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

afterEach(() => vi.unstubAllEnvs());

describe("financial portal navigation", () => {
  it("keeps travel navigation unchanged by default and exposes the member portal only when enabled", () => {
    vi.stubEnv("USOTA_FINANCIAL_PORTAL_ENABLED", "");
    const render = () => renderToStaticMarkup(createElement(PortalHeader, {
      area: "client", name: "Synthetic Member",
    }));
    expect(render()).not.toContain('href="/dashboard"');
    vi.stubEnv("USOTA_FINANCIAL_PORTAL_ENABLED", "true");
    expect(render()).toContain('href="/dashboard"');
  });

  it("shows admin navigation only to admins and retains a link to travel", () => {
    const render = (role: string) => renderToStaticMarkup(createElement(FinancialPortalHeader, {
      area: "member", name: "Synthetic Member", role,
    }));
    expect(render("user")).not.toContain('href="/admin"');
    expect(render("admin")).toContain('href="/admin"');
    expect(render("user")).toContain('href="/client"');
  });
});
