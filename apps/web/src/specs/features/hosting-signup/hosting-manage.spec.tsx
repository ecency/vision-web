import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const tenantsByOwner = vi.hoisted(() => vi.fn());
vi.mock("@/features/hosting-signup/hosting-api", async () => ({
  ...(await vi.importActual<object>("@/features/hosting-signup/hosting-api")),
  hostingApi: { tenantsByOwner, paymentMethods: vi.fn(async () => ({})) }
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));
vi.mock("@/features/hosting-signup/custom-domain-manager", () => ({ CustomDomainManager: () => null }));
vi.mock("@/features/hosting-signup/custom-domain-upgrade", () => ({ CustomDomainUpgrade: () => null }));
vi.mock("@/features/hosting-signup/tenant-settings", () => ({ TenantSettings: () => null }));

import { HostingManage } from "@/features/hosting-signup/hosting-manage";

describe("HostingManage renewal", () => {
  it.each([
    ["active", true],
    ["expired", true],
    ["inactive", false],
    ["suspended", false]
  ])("a blog that is %s offers to renew: %s", async (subscriptionStatus, offered) => {
    tenantsByOwner.mockResolvedValue({
      tenants: [{ username: "hive-1", owner: "alice", type: "community", subscriptionStatus, subscriptionPlan: "standard" }]
    });
    renderWithQueryClient(<HostingManage />);
    await screen.findByText("hive-1");
    expect(screen.queryByText("hosting.manage-renew")?.getAttribute("href")).toBe(
      offered ? "/hosting?resume=hive-1" : undefined
    );
  });
});
