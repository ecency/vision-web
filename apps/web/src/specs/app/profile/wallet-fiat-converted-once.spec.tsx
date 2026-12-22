import { vi, describe, it, expect, beforeEach } from "vitest";
import React from "react";
import { screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { renderWithQueryClient } from "@/specs/test-utils";

// Wallet prices arrive in the user's currency already: a figure built from them must not be converted again.
// Here one US dollar is 100 in the user's currency.
const ASSETS: Record<string, { name: string; title: string; price: number; accountBalance: number }> = {
  HBD: { name: "HBD", title: "Hive Dollar", price: 100, accountBalance: 90 },
  HIVE: { name: "HIVE", title: "Hive", price: 20, accountBalance: 40 }
};

const walletList = vi.hoisted(() => ({ assets: ["HBD", "HIVE"] }));
const params = vi.hoisted(() => ({ token: undefined as string | undefined, username: "alice" }));

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => ({ activeUser: null }) }));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (select: (s: object) => unknown) =>
    select({ currency: "rub", currencyRate: 100, currencySymbol: "R" })
}));
vi.mock("next/navigation", () => ({
  useParams: () => params,
  usePathname: () => `/@alice/wallet/${params.token ?? ""}`
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountWalletAssetInfoQueryOptions: (_username: string, asset: string) => ({
    queryKey: ["asset", asset.toUpperCase()],
    queryFn: () => ASSETS[asset.toUpperCase()],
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
  getAllTokensListQueryOptions: () => ({ queryKey: ["tokens"], queryFn: () => ({}), staleTime: Infinity }),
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
  HiveEngineClaimRewardsButton: () => null,
  useHiveEngineClaimRewardsState: () => ({})
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-hbd-interest", () => ({
  ProfileWalletHbdInterest: () => null
}));
vi.mock("@/app/(dynamicPages)/profile/_components/savings-withdraw", () => ({
  SavingsWithdrawPendingLink: () => null
}));

import { ProfileWalletSummary } from "@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-summary";
import { ProfileWalletTokenSummary } from "@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-token-summary";

describe("wallet figures in the user's currency", () => {
  beforeEach(() => {
    params.token = undefined;
    localStorage.clear();
  });

  it("converts the distribution amounts once", async () => {
    renderWithQueryClient(<ProfileWalletSummary />);
    await screen.findByText("R 9,800.00");
    const details = within(document.getElementById("wallet-details")!);
    expect(details.getByText("HBD").closest("div")).toHaveTextContent("R 9,000.00");
  });

  it("groups holdings under 75 dollars, not under 75 of the user's currency", async () => {
    renderWithQueryClient(<ProfileWalletSummary />);
    await screen.findByText("R 9,800.00");
    const details = within(document.getElementById("wallet-details")!);
    // HIVE is worth 800, which is 8 dollars.
    expect(details.queryByText("HIVE")).toBeNull();
    expect(details.getByText("Other").closest("div")).toHaveTextContent("R 800.00");
  });

  it("lists small holdings whose share rounds to 0%", async () => {
    ASSETS.HBD.accountBalance = 9000;
    try {
      renderWithQueryClient(<ProfileWalletSummary />);
      await screen.findByText("R 900,800.00");
      const details = within(document.getElementById("wallet-details")!);
      expect(details.getByText("Other").closest("div")).toHaveTextContent("R 800.00");
    } finally {
      ASSETS.HBD.accountBalance = 90;
    }
  });

  it("converts the token page's balance once", async () => {
    params.token = "hbd";
    renderWithQueryClient(<ProfileWalletTokenSummary />);
    await screen.findByText("Hive Dollar");
    expect(await screen.findByText("R 9,000.00")).toBeInTheDocument();
  });
});
