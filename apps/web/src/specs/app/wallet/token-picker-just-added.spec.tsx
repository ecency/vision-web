import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestQueryClient, renderWithQueryClient } from "@/specs/test-utils";

const mocks = vi.hoisted(() => ({
  save: vi.fn(async (_: unknown) => undefined),
  // Made from an answer of a minute ago, before LEO was added.
  list: ["HIVE"],
  tokens: undefined as unknown
}));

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
        tokens: mocks.tokens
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
  getAccountWalletListQueryOptions: () => ({
    queryKey: ["ecency-wallets", "list", "alice", "usd"],
    queryFn: () => mocks.list
  }),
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

const LEO = { symbol: "LEO", type: "ENGINE", meta: { show: true } };
beforeEach(() => {
  mocks.list = ["HIVE"];
  mocks.tokens = [
    LEO,
    { symbol: "BTC", type: "CHAIN", meta: { address: "bc1-mine", show: false } }
  ];
});
afterEach(() => void vi.useRealTimers());

it("keeps the ticks of an open window when the wallet list is read again", async () => {
  const queryClient = createTestQueryClient();
  renderWithQueryClient(<ProfileWalletTokenPicker />, { queryClient });
  fireEvent.click(await screen.findByText("profile-wallet.setup-tokens"));
  await screen.findByText("Leo token");
  fireEvent.click(box("Pob token"));
  // As a few seconds after a save: the list now knows LEO.
  mocks.list = ["HIVE", "LEO"];
  await act(() => queryClient.invalidateQueries({ queryKey: ["ecency-wallets", "list"] }));
  await act(async () => void (await new Promise((done) => setTimeout(done, 30))));
  expect(isTicked("Pob token")).toBe("true");
});

it("shows the wallet of a profile with an empty entry in its tokens", async () => {
  mocks.tokens = [null, LEO];
  renderWithQueryClient(<ProfileWalletTokenPicker />);
  fireEvent.click(await screen.findByText("profile-wallet.setup-tokens"));
  await screen.findByText("Leo token");
  expect(isTicked("Leo token")).toBe("true");
});

it("ticks what the wallet shows for a profile that never chose its tokens", async () => {
  mocks.tokens = undefined;
  mocks.list = ["HIVE", "POB"];
  renderWithQueryClient(<ProfileWalletTokenPicker />);
  fireEvent.click(await screen.findByText("profile-wallet.setup-tokens"));
  await screen.findByText("Leo token");
  await waitFor(() => expect(isTicked("Pob token")).toBe("true"));
  expect(isTicked("Leo token")).toBe("false");
});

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
