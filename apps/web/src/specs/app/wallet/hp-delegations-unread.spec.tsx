import { screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const h = vi.hoisted(() => ({ read: vi.fn() }));

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountWalletAssetInfoQueryOptions: () => ({ queryKey: ["hp"], queryFn: h.read })
}));
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => ({ activeUser: null }) }));
vi.mock("@/features/shared/transfer", () => ({ Transfer: () => null }));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components", () => ({
  ProfileWalletTokenHistoryCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ProfileWalletPromoCarousel: () => null
}));
vi.mock(
  "@/app/(dynamicPages)/profile/[username]/wallet/(token)/hp/_components/received-vesting-dialog",
  () => ({ ReceivedVesting: () => null })
);
vi.mock(
  "@/app/(dynamicPages)/profile/[username]/wallet/(token)/hp/_components/delegated-vesting-dialog",
  () => ({ DelegatedVesting: () => null })
);

import { HpDelegationsCard } from "@/app/(dynamicPages)/profile/[username]/wallet/(token)/hp/_components/hp-delegations-card";

const amounts = () => screen.getAllByRole("button").map((card) => card.lastElementChild?.textContent);

beforeEach(() => void h.read.mockReset());

it("does not say that nothing is delegated before that is known", async () => {
  let answer: (v: unknown) => void = () => {};
  h.read.mockImplementation(() => new Promise((r) => (answer = r)));
  renderWithQueryClient(<HpDelegationsCard username="alice" />);
  expect(amounts()).toEqual(["...", "..."]);

  answer({
    name: "HP",
    parts: [
      { name: "outgoing_delegations", balance: 1500 },
      { name: "incoming_delegations", balance: 0 }
    ]
  });
  await waitFor(() => expect(amounts()).toEqual(["1,500", "0"]));
});

it("nor when it could not be read", async () => {
  h.read.mockRejectedValue(new Error("down"));
  renderWithQueryClient(<HpDelegationsCard username="alice" />);
  await waitFor(() => expect(h.read).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 20));
  expect(amounts()).toEqual(["...", "..."]);
});
