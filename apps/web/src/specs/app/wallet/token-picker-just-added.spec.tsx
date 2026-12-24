import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createTestQueryClient, renderWithQueryClient } from "@/specs/test-utils";

const mocks = vi.hoisted(() => ({ save: vi.fn(async (_: unknown) => undefined) }));

vi.mock("next/navigation", () => ({ useParams: () => ({ username: "alice" }) }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));
vi.mock("@/utils/user-token", () => ({ getAccessToken: () => "token" }));
vi.mock("@/features/wallet", () => ({ getTokenLogo: () => null }));
vi.mock("@/features/shared", () => ({ SearchBox: () => null }));
vi.mock("@/utils", () => ({ getSdkAuthContext: () => ({}), getUser: () => ({}), random: () => 1 }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountFullQueryOptions: () => ({
    queryKey: ["account"],
    queryFn: () => ({
      name: "alice",
      profile: {
        tokens: [
          { symbol: "LEO", type: "ENGINE", meta: { show: true } },
          { symbol: "BTC", type: "CHAIN", meta: { address: "bc1-mine", show: false } }
        ]
      }
    })
  }),
  checkUsernameWalletsPendingQueryOptions: () => ({
    queryKey: ["pending"],
    queryFn: () => ({ exist: false })
  })
}));
vi.mock("@ecency/sdk/wallets", () => ({
  EcencyWalletCurrency: { BTC: "BTC", ETH: "ETH", SOL: "SOL" },
  // Made from an answer of a minute ago, before LEO was added.
  getAccountWalletListQueryOptions: () => ({ queryKey: ["list"], queryFn: () => ["HIVE"] }),
  getAllTokensListQueryOptions: () => ({
    queryKey: ["all"],
    queryFn: () => ({
      basic: ["HIVE"],
      external: ["BTC", "ETH", "SOL"],
      layer2: [
        { symbol: "LEO", name: "Leo token" },
        { symbol: "POB", name: "Pob token" }
      ]
    })
  }),
  useSaveWalletInformationToMetadata: () => ({ mutateAsync: mocks.save })
}));

import { ProfileWalletTokenPicker } from "@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-token-picker";

const box = (row: string) =>
  screen
    .getAllByRole("checkbox")
    .find((element) => element.parentElement?.textContent?.includes(row))!;
const isTicked = (row: string) => box(row).getAttribute("aria-checked");

afterEach(() => void vi.useRealTimers());

it("keeps a token that was added a moment ago when another one is added", async () => {
  const queryClient = createTestQueryClient();
  const refreshed = vi.spyOn(queryClient, "invalidateQueries");
  renderWithQueryClient(<ProfileWalletTokenPicker />, { queryClient });
  fireEvent.click(await screen.findByText("profile-wallet.setup-tokens"));
  await screen.findByText("Leo token");
  expect(isTicked("Leo token")).toBe("true");
  expect(isTicked("BTC")).toBe("false");

  vi.useFakeTimers();
  fireEvent.click(box("Pob token"));
  await act(async () => void fireEvent.click(screen.getByText("g.save")));
  const saved = mocks.save.mock.calls[0][0] as { currency: string; show: boolean }[];
  expect(saved.filter(({ show }) => show).map(({ currency }) => currency)).toEqual([
    "HIVE",
    "LEO",
    "POB"
  ]);

  // The lists in every currency, once the change is in a block.
  refreshed.mockClear();
  await act(async () => vi.advanceTimersByTime(3000));
  expect(refreshed).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTime(2000));
  expect(refreshed.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
    ["wallet", "portfolio", "v2", "alice"],
    ["ecency-wallets", "list", "alice"]
  ]);
});
