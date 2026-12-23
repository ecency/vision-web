import { screen } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { getAccountRcQueryOptions, getRcStatsQueryOptions } from "@ecency/sdk";
import React from "react";
import { expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockFullAccount, renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@ecency/sdk", async () => await vi.importActual<object>("@ecency/sdk"));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/config", () => ({ EcencyConfigManager: { Conditional: () => null } }));
vi.mock("@/features/shared", () => ({
  FollowControls: () => null,
  HivePosh: () => null,
  UserAvatar: () => null
}));
vi.mock("@/features/shared/favorite-btn", () => ({ FavoriteBtn: () => null }));
vi.mock("@/features/newsletter", () => ({
  NewsletterGate: () => null,
  DigestSubscribeButton: () => null
}));
vi.mock("@/features/pro", () => ({ ProBadge: () => null }));
vi.mock("@/features/chat/components/official-badge", () => ({ OfficialBadge: () => null }));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components/finalize-community-banner", () => ({
  FinalizeCommunityBanner: () => null
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components/profile-info", () => ({
  ProfileInfo: () => null
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components/rc-info", () => ({
  ResourceCreditsInfo: ({ rcPercent }: { rcPercent: number }) => <output>{rcPercent}</output>
}));

import { ProfileCard } from "@/app/(dynamicPages)/profile/[username]/_components/profile-card";
import { AvailableCredits } from "@/features/shared/available-credits";

// What a node answers about an account it has not heard of yet.
const show = (ui: React.ReactElement) => {
  // Some queries are not switched off by the setting below.
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  vi.mocked(useActiveAccount).mockReturnValue({ username: undefined, account: undefined } as any);
  const queryClient = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  queryClient.setQueryData(getAccountRcQueryOptions("newcomer").queryKey, []);
  queryClient.setQueryData(getAccountRcQueryOptions("veteran").queryKey, [
    {
      account: "veteran",
      rc_manabar: { current_mana: "100", last_update_time: Math.floor(Date.now() / 1000) },
      max_rc: "100",
      delegated_rc: 0,
      received_delegated_rc: 0
    }
  ] as any);
  queryClient.setQueryData(getRcStatsQueryOptions().queryKey, { ops: {} } as any);
  return renderWithQueryClient(ui, { queryClient });
};

it("a composer opens for an account without known resource credits", () => {
  const bar = () => <AvailableCredits username="newcomer" operation={"comment_operation" as any} />;
  // The bar itself comes with the next change, such as the first letter typed.
  show(bar()).rerender(bar());
  expect(screen.queryByRole("progressbar")).not.toBeNull();
});

it("a composer shows such an account nothing of the one before", () => {
  const bar = (username: string) => (
    <AvailableCredits username={username} operation={"comment_operation" as any} />
  );
  const view = show(bar("veteran"));
  const width = () => view.container.querySelector<HTMLElement>(".available-credits-indicator")?.style.width;
  view.rerender(bar("veteran"));
  expect(width()).toBe("100%");
  view.rerender(bar("newcomer"));
  view.rerender(bar("newcomer"));
  expect(width()).toBe("0%");
});

it("the profile of such an account opens", () => {
  show(<ProfileCard account={mockFullAccount({ name: "newcomer" }) as any} />);
  expect(screen.getByRole("status").textContent).toBe("100");
});
