import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const h = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/utils", async () => await vi.importActual("@/utils"));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountWalletAssetInfoQueryOptions: () => ({ queryKey: ["hp"], queryFn: h.read }),
  getDynamicPropsQueryOptions: () => ({
    queryKey: ["dynamic-props"],
    queryFn: async () => ({ hivePerMVests: 500 })
  }),
  getHivePowerDelegatesInfiniteQueryOptions: () => ({
    queryKey: ["hp-delegates", "alice"],
    queryFn: async () => [
      { delegator: "alice", delegatee: "bob", vesting_shares: "3000000.000000 VESTS" }
    ]
  })
}));
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => ({ activeUser: null }) }));
vi.mock("@/features/shared", () => ({
  LinearProgress: () => null,
  ProfileLink: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  UserAvatar: () => null,
  error: vi.fn()
}));
vi.mock("@/api/sdk-mutations", () => ({ useDelegateVestingSharesMutation: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/features/shared/transfer", () => ({ Transfer: () => null }));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components", () => ({
  ProfileWalletTokenHistoryCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ProfileWalletPromoCarousel: () => null
}));
vi.mock(
  "@/app/(dynamicPages)/profile/[username]/wallet/(token)/hp/_components/received-vesting-dialog",
  () => ({ ReceivedVesting: () => null })
);

import { HpDelegationsCard } from "@/app/(dynamicPages)/profile/[username]/wallet/(token)/hp/_components/hp-delegations-card";

const underTitle = async () => {
  fireEvent.click(screen.getAllByRole("button")[0]);
  await screen.findByText("bob");
  return () => screen.getByText("delegated-vesting.title").nextElementSibling?.textContent;
};

it("the dialog says what is left of the total", async () => {
  h.read.mockResolvedValue({ parts: [{ name: "outgoing_delegations", balance: 1600 }] });
  renderWithQueryClient(<HpDelegationsCard username="alice" />);
  await screen.findByText("1,600");
  const text = await underTitle();
  await waitFor(() => expect(text()).toBe("100.000"));
});

it("and nothing about it while the total is not known", async () => {
  h.read.mockRejectedValue(new Error("down"));
  renderWithQueryClient(<HpDelegationsCard username="alice" />);
  await waitFor(() => expect(h.read).toHaveBeenCalled());
  const text = await underTitle();
  await new Promise((r) => setTimeout(r, 50));
  expect(text()).toBe("");
});
