import { vi, describe, it, expect, afterEach, beforeEach } from "vitest";
import React from "react";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { useQuery } from "@tanstack/react-query";
import { getAccountWalletAssetInfoQueryOptions } from "@ecency/sdk";
import { createTestQueryClient, renderWithQueryClient } from "@/specs/test-utils";

// #2259: Ecency Points carry no fiat value. The web hides it on its own, so a POINTS price from any source
// (an older SDK, a server rate) never reaches the wallet; POINTS is priced here to prove that.
const ASSETS: Record<string, { name: string; title: string; price: number; accountBalance: number }> = {
  HBD: { name: "HBD", title: "Hive Dollar", price: 1, accountBalance: 100 },
  HIVE: { name: "HIVE", title: "Hive", price: 0.0288, accountBalance: 10000 },
  HP: { name: "HP", title: "Hive Power", price: 0.0288, accountBalance: 5000 },
  POINTS: { name: "POINTS", title: "Ecency Points", price: 0.002, accountBalance: 1000000 }
};

const walletList = vi.hoisted(() => ({
  assets: ["HBD", "HIVE", "POINTS"] as string[] | undefined
}));
// Assets nobody gives an answer about.
const unread = vi.hoisted(() => new Set<string>());
const reads = vi.hoisted(() => ({ count: 0 }));
const sideChain = vi.hoisted(() => ({ tokens: [] as { symbol: string; metadata: string }[] }));
const params = vi.hoisted(() => ({ token: undefined as string | undefined, username: "alice" }));

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => ({ activeUser: null }) }));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (select: (s: { currency: string; currencyRate: number }) => unknown) =>
    select({ currency: "usd", currencyRate: 1 })
}));
vi.mock("next/navigation", () => ({
  useParams: () => params,
  usePathname: () => `/@alice/wallet/${params.token ?? ""}`
}));
vi.mock("@/features/shared", async () => ({
  ...(await vi.importActual<object>("@/features/shared")),
  FormattedCurrency: ({ value }: { value: number }) => <span data-testid="fiat">{String(value)}</span>
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountWalletAssetInfoQueryOptions: (_username: string, asset: string) => ({
    queryKey: ["asset", asset.toUpperCase()],
    queryFn: async () => {
      reads.count++;
      if (unread.has(asset.toUpperCase())) throw new Error("no answer");
      return ASSETS[asset.toUpperCase()];
    },
    staleTime: Infinity
  })
}));
vi.mock("@ecency/sdk/wallets", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk/wallets")),
  getAccountWalletListQueryOptions: () => ({
    queryKey: ["wallet-list"],
    queryFn: () => walletList.assets,
    staleTime: Infinity
  }),
  getAllTokensListQueryOptions: () => ({
    queryKey: ["tokens"],
    queryFn: () => ({ layer2: sideChain.tokens }),
    staleTime: Infinity
  }),
  getTokenOperationsQueryOptions: () => ({ queryKey: ["ops"], queryFn: () => [], staleTime: Infinity })
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-pending-earnings", () => ({
  ProfileWalletPendingEarnings: () => null
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-tokens-list", () => ({
  ProfileWalletTokensList: () => null
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-claim-points-button", () => ({
  ProfileWalletClaimPointsButton: () => null,
  useProfileWalletPointsClaimState: () => ({})
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-hp-claim-rewards-button", () => ({
  ProfileWalletHpClaimRewardsButton: () => null,
  useProfileWalletHpClaimState: () => ({})
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-hbd-claim-rewards-button", () => ({
  ProfileWalletHbdClaimRewardsButton: () => null,
  useProfileWalletHbdClaimState: () => ({})
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-hive-claim-rewards-button", () => ({
  ProfileWalletHiveClaimRewardsButton: () => null,
  useProfileWalletHiveClaimState: () => ({})
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/(token)/[token]/_components/hive-engine-claim-rewards-button", () => ({
  // It reads the same asset as the page.
  HiveEngineClaimRewardsButton: () => {
    useQuery({ ...getAccountWalletAssetInfoQueryOptions("alice", params.token!), refetchOnMount: "always" });
    return <button>claim</button>;
  },
  useHiveEngineClaimRewardsState: () => ({})
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-hbd-interest", () => ({
  ProfileWalletHbdInterest: () => null
}));
vi.mock("@/app/(dynamicPages)/profile/_components/savings-withdraw", () => ({
  SavingsWithdrawPendingLink: () => null
}));

import { ProfileWalletSummary } from "@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-summary";
import { ProfileWalletTokensListItem } from "@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-tokens-list-item";
import { ProfileWalletTokenSummary } from "@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-token-summary";
import { WalletOperationCardWrapper } from "@/features/wallet/operations/wallet-operation-card-wrapper";

describe("Ecency Points have no fiat value on the web wallet", () => {
  beforeEach(() => {
    walletList.assets = ["HBD", "HIVE", "POINTS"];
    params.token = undefined;
    localStorage.clear();
  });

  it("leaves POINTS out of the wallet total", async () => {
    renderWithQueryClient(<ProfileWalletSummary />);
    // HBD 100 x 1 + HIVE 10000 x 0.0288; POINTS would add 2000
    expect(await screen.findByText("388")).toBeInTheDocument();
  });

  it("leaves POINTS out of the distribution", async () => {
    renderWithQueryClient(<ProfileWalletSummary />);
    await screen.findByText("388");
    const details = document.getElementById("wallet-details")!;
    expect(within(details).getAllByText("HBD").length).toBeGreaterThan(0);
    expect(within(details).getAllByText("HIVE").length).toBeGreaterThan(0);
    expect(within(details).queryByText("POINTS")).toBeNull();
  });

  it("stops loading when POINTS is the only holding", async () => {
    walletList.assets = ["POINTS"];
    renderWithQueryClient(<ProfileWalletSummary />);
    const details = document.getElementById("wallet-details")!;
    await waitFor(() => expect(details.querySelector(".animate-pulse")).toBeNull());
    expect(screen.getByText("0")).toBeInTheDocument();
  });

  it("still shows the distribution when one fiat asset remains", async () => {
    walletList.assets = ["HBD", "POINTS"];
    renderWithQueryClient(<ProfileWalletSummary />);
    const details = document.getElementById("wallet-details")!;
    await waitFor(() => expect(within(details).getAllByText("HBD").length).toBeGreaterThan(0));
    expect(within(details).queryByText("POINTS")).toBeNull();
  });

  it("shows no price on the POINTS token row", async () => {
    renderWithQueryClient(<ProfileWalletTokensListItem asset="points" username="alice" />);
    await screen.findByText("Ecency Points");
    expect(screen.queryByTestId("fiat")).toBeNull();
  });

  it("still shows the price on other token rows", async () => {
    renderWithQueryClient(<ProfileWalletTokensListItem asset="hbd" username="alice" />);
    await screen.findByText("Hive Dollar");
    expect(screen.getByTestId("fiat")).toHaveTextContent("1");
  });

  it("shows no price and no fiat balance on the POINTS page", async () => {
    params.token = "points";
    renderWithQueryClient(<ProfileWalletTokenSummary />);
    await screen.findByText("Ecency Points");
    expect(screen.queryByTestId("fiat")).toBeNull();
    expect(screen.queryByText("profile-wallet.summary-fiat-balance")).toBeNull();
  });

  it("keeps the price and fiat balance on other token pages", async () => {
    params.token = "hbd";
    renderWithQueryClient(<ProfileWalletTokenSummary />);
    await screen.findByText("Hive Dollar");
    expect(screen.getAllByTestId("fiat").length).toBe(2);
    expect(screen.getByText("profile-wallet.summary-fiat-balance")).toBeInTheDocument();
  });
});

// A zero while the balance loads, or when it could not be read, looks like an empty account.
describe("balance on a token page", () => {
  const { HIVE, POINTS } = ASSETS;
  const totals = () =>
    screen.queryAllByTestId("fiat").filter((el) => !el.closest("#wallet-details"));
  beforeEach(() => {
    params.token = "hive";
  });
  afterEach(() => {
    ASSETS.HIVE = HIVE;
    ASSETS.POINTS = POINTS;
    delete ASSETS.BTC;
    unread.clear();
    sideChain.tokens = [];
    walletList.assets = ["HBD", "HIVE", "POINTS"];
  });

  it("shows no number before it is there", async () => {
    let answer: (value: typeof HIVE) => void = () => {};
    ASSETS.HIVE = new Promise((resolve) => (answer = resolve)) as never;
    renderWithQueryClient(<ProfileWalletTokenSummary />);
    expect(document.querySelector(".animate-pulse")).not.toBeNull();
    expect(screen.queryByText("profile-wallet.summary-available")).toBeNull();

    answer(HIVE);
    expect(await screen.findByText("10,000.000")).toBeInTheDocument();
  });

  it("says when it could not be read, and tries again", async () => {
    unread.add("HIVE");
    const queryClient = createTestQueryClient();
    // The answer without the balance is in there, and counts as fresh for a minute.
    const portfolio = ["wallet", "portfolio", "v2", "alice", "usd"];
    queryClient.setQueryData(portfolio, {});
    const sideChainBalances = ["assets", "hive-engine", "balances", "alice"];
    queryClient.setQueryData(sideChainBalances, []);
    renderWithQueryClient(<ProfileWalletTokenSummary />, { queryClient });
    expect(await screen.findByText("profile-wallet.balance-load-error")).toBeInTheDocument();
    expect(screen.queryByText(/^0/)).toBeNull();

    unread.clear();
    fireEvent.click(screen.getByText("g.try-again"));
    expect(queryClient.getQueryState(portfolio)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(sideChainBalances)?.isInvalidated).toBe(true);
    expect(await screen.findByText("10,000.000")).toBeInTheDocument();
  });

  it("does not ask again and again for one that can not be read", async () => {
    unread.add("HIVE");
    reads.count = 0;
    renderWithQueryClient(<ProfileWalletTokenSummary />);
    await screen.findByText("profile-wallet.balance-load-error");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(reads.count).toBe(1);
    expect(screen.getByText("profile-wallet.balance-load-error")).toBeInTheDocument();
  });

  it("says so in the list of tokens too, and leads to the page", async () => {
    unread.add("HIVE");
    renderWithQueryClient(<ProfileWalletTokensListItem asset="HIVE" username="alice" />);
    expect(await screen.findByText("profile-wallet.balance-load-error")).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/@alice/wallet/hive");
    expect(screen.getAllByText("HIVE")).not.toEqual([]);
    expect(screen.queryByText(/^0/)).toBeNull();
    expect(screen.queryByTestId("fiat")).toBeNull();
  });

  it.each([
    ["HIVE", "HBD"],
    ["HBD", "HIVE"],
    ["HP", "HBD"]
  ])("gives no total without %s", async (asset, other) => {
    walletList.assets = ["HBD", "HIVE", "HP"];
    unread.add(asset);
    renderWithQueryClient(<ProfileWalletSummary />);
    expect(await screen.findByText("profile-wallet.balance-load-error")).toBeInTheDocument();
    // The part that was read keeps its amount.
    expect(within(document.getElementById("wallet-details")!).getAllByText(other)).not.toEqual([]);
  });

  it("shows no total before the assets are known", async () => {
    renderWithQueryClient(<ProfileWalletSummary />);
    expect(screen.queryByTestId("fiat")).toBeNull();
    expect(await screen.findByText("388")).toBeInTheDocument();
  });

  it("says that there is none when the list of the assets can not be read", async () => {
    walletList.assets = undefined;
    renderWithQueryClient(<ProfileWalletSummary />);
    expect(await screen.findByText("profile-wallet.balance-load-error")).toBeInTheDocument();
    expect(screen.queryByTestId("fiat")).toBeNull();
  });

  it("does not wait for a coin of another chain that did not answer at first", async () => {
    walletList.assets = ["HBD", "HIVE", "BTC"];
    unread.add("BTC");
    const queryClient = createTestQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: 3, retryDelay: 60_000 } });
    renderWithQueryClient(<ProfileWalletSummary />, { queryClient });
    expect(await screen.findByText("388")).toBeInTheDocument();
  });

  it("waits for the first answer about a coin of another chain", async () => {
    walletList.assets = ["HBD", "HIVE", "BTC"];
    ASSETS.BTC = new Promise(() => {}) as never;
    renderWithQueryClient(<ProfileWalletSummary />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(totals()).toEqual([]);
  });

  it("does not take the total away while a coin that never answers is asked again", async () => {
    walletList.assets = ["HBD", "HIVE", "BTC"];
    unread.add("BTC");
    const queryClient = createTestQueryClient();
    renderWithQueryClient(<ProfileWalletSummary />, { queryClient });
    expect(await screen.findByText("388")).toBeInTheDocument();
    unread.clear();
    ASSETS.BTC = new Promise(() => {}) as never;
    void queryClient.invalidateQueries({ queryKey: ["asset", "BTC"] });
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(queryClient.getQueryState(["asset", "BTC"])?.fetchStatus).toBe("fetching");
    expect(totals()).toHaveLength(1);
  });

  it("waits for the money of the chain itself", async () => {
    unread.add("HIVE");
    const queryClient = createTestQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: 3, retryDelay: 60_000 } });
    renderWithQueryClient(<ProfileWalletSummary />, { queryClient });
    await waitFor(() => expect(queryClient.getQueryState(["asset", "HIVE"])?.fetchFailureCount).toBe(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    // The part that was read is in the details, no total above them.
    expect(totals()).toEqual([]);
  });

  it("does not wait for the points, which are not in the total", async () => {
    ASSETS.POINTS = new Promise(() => {}) as never;
    renderWithQueryClient(<ProfileWalletSummary />);
    expect(await screen.findByText("388")).toBeInTheDocument();
  });

  it("gives none without the price of one of them", async () => {
    ASSETS.HIVE = { ...HIVE, price: 0 };
    renderWithQueryClient(<ProfileWalletSummary />);
    expect(await screen.findByText("profile-wallet.balance-load-error")).toBeInTheDocument();
  });

  it("needs no price for an empty one", async () => {
    ASSETS.HIVE = { ...HIVE, price: 0, accountBalance: 0 };
    renderWithQueryClient(<ProfileWalletSummary />);
    expect(await screen.findAllByText("100")).not.toEqual([]);
    expect(screen.queryByText("profile-wallet.balance-load-error")).toBeNull();
  });

  it("keeps the total when a later read fails", async () => {
    const queryClient = createTestQueryClient();
    renderWithQueryClient(<ProfileWalletSummary />, { queryClient });
    await screen.findByText("388");
    unread.add("HIVE");
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ["asset", "HIVE"] });
      // The page hears of it a moment later.
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(queryClient.getQueryState(["asset", "HIVE"])?.status).toBe("error");
    expect(screen.getByText("388")).toBeInTheDocument();
  });

  it("shows the sign of the asset also where no account is chosen yet", async () => {
    unread.add("HIVE");
    renderWithQueryClient(<WalletOperationCardWrapper label="to" asset="HIVE" username="" />);
    await waitFor(() => expect(document.querySelector("svg")).not.toBeNull());
  });

  it("shows the one of a side chain token, never that of Ecency", async () => {
    sideChain.tokens = [
      { symbol: "LEO", metadata: '{"icon":"https://example.com/leo.png"}' },
      { symbol: "ODD", metadata: "" }
    ];
    unread.add("LEO").add("ODD").add("BEE");
    const card = async (asset: string) => {
      const { container, unmount } = renderWithQueryClient(
        <WalletOperationCardWrapper label="to" asset={asset} username="" />
      );
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      const pictures = [...container.querySelectorAll("img")].map((img) => img.getAttribute("src") ?? "");
      unmount();
      return pictures.filter((src) => !src.includes("/u/")).length + (pictures.some((src) => src.includes("logo.svg")) ? 10 : 0);
    };
    expect(await card("LEO")).toBe(1);
    expect(await card("ODD")).toBe(0);
    expect(await card("BEE")).toBe(0);
    expect(await card("POINTS")).toBe(11);
  });

  it("gives one without a side chain token", async () => {
    walletList.assets = ["HBD", "HIVE", "BEE"];
    unread.add("BEE");
    renderWithQueryClient(<ProfileWalletSummary />);
    expect(await screen.findByText("388")).toBeInTheDocument();
  });
});
