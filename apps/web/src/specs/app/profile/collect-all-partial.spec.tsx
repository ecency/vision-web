import { fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const m = vi.hoisted(() => ({
  claimRewards: vi.fn(),
  claimPoints: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  invalidateWallet: vi.fn()
}));

vi.mock("next/navigation", () => ({ useParams: () => ({ username: "%40alice" }) }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));
vi.mock("@/features/shared", () => ({ success: m.success, error: m.error }));
vi.mock("@/api/sdk-mutations", () => ({
  useClaimRewardsMutation: () => ({ mutateAsync: m.claimRewards })
}));
vi.mock("@/features/wallet/utils/invalidate-wallet-queries", () => ({
  invalidateWalletQueries: m.invalidateWallet
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  getAccessToken: () => "token",
  HiveWallet: class {
    hasUnclaimedRewards = true;
  }
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountFullQueryOptions: () => ({
    queryKey: ["account"],
    queryFn: async () => ({
      reward_hive_balance: "1.000 HIVE",
      reward_hbd_balance: "0.000 HBD",
      reward_vesting_balance: "0.000000 VESTS"
    })
  }),
  getDynamicPropsQueryOptions: () => ({ queryKey: ["props"], queryFn: async () => ({}) }),
  getPointsQueryOptions: () => ({
    queryKey: ["points", "alice", 0],
    queryFn: async () => ({ points: "1.000", uPoints: "2.000" })
  }),
  useClaimPoints: () => ({ mutateAsync: m.claimPoints })
}));

import { ProfileWalletCollectAllButton } from "@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-collect-all-button";

const collect = async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderWithQueryClient(<ProfileWalletCollectAllButton />, { queryClient });
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  fireEvent.click(await screen.findByRole("button"));
};

beforeEach(() => Object.values(m).forEach((mock) => mock.mockReset()));

it("tells that the earnings were collected also when there were no points left to collect", async () => {
  m.claimPoints.mockRejectedValue(new Error("[SDK][Points][Claim] - nothing to claim"));
  await collect();

  await waitFor(() => expect(m.success).toHaveBeenCalledTimes(1));
  expect(m.success).toHaveBeenCalledWith("wallet.claim-reward-balance-ok");
  expect(m.invalidateWallet).toHaveBeenCalledWith(expect.anything(), "alice");
  expect(m.error).toHaveBeenCalledWith("chain-error.must-claim", expect.anything());
});

it("tells only what went wrong when nothing was collected", async () => {
  m.claimRewards.mockRejectedValue(new Error("refused"));
  await collect();

  await waitFor(() => expect(m.error).toHaveBeenCalledTimes(1));
  expect(m.success).not.toHaveBeenCalled();
  expect(m.claimPoints).not.toHaveBeenCalled();
});
