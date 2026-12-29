import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockUseBroadcastMutation = vi.hoisted(() => vi.fn());
const invalidateQueries = vi.hoisted(() => vi.fn());

vi.mock("@/modules/core/mutations", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/core/mutations")>();
  return { ...actual, useBroadcastMutation: mockUseBroadcastMutation };
});

vi.mock("@/modules/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/core")>();
  return { ...actual, getQueryClient: () => ({ invalidateQueries, refetchQueries: vi.fn() }) };
});

vi.mock("@/modules/analytics", () => ({
  EcencyAnalytics: { useRecordActivity: () => ({ mutateAsync: vi.fn() }) },
}));

import { QueryKeys } from "@/modules/core";
import { AssetOperation } from "../types";
import { delegationKeys } from "./delegation-keys";
import { useWalletOperation } from "./use-wallet-operation";

// #1973: the wallet links to pending savings withdrawals. After a withdrawal
// the list must refetch, or the new one only shows after a reload.
describe("useWalletOperation invalidation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockUseBroadcastMutation.mockReset();
    mockUseBroadcastMutation.mockReturnValue({});
    invalidateQueries.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function succeed(asset: string, operation: AssetOperation, payload: object = { from: "alice" }) {
    useWalletOperation("alice", asset, operation);
    const onSuccess = mockUseBroadcastMutation.mock.calls[0][3] as (result: unknown, payload: object) => void;
    onSuccess({}, payload);
    vi.runAllTimers();
    return invalidateQueries.mock.calls.map(([arg]) => arg.queryKey);
  }

  it.each(["HIVE", "HBD"])("refetches the pending withdrawals after a %s savings withdrawal", (asset) => {
    expect(succeed(asset, AssetOperation.WithdrawFromSavings)).toContainEqual(
      QueryKeys.wallet.savingsWithdraw("alice")
    );
  });

  // What the wallet shows of the account itself: a power down that runs, claimed interest.
  it.each([
    ["HP", AssetOperation.PowerDown],
    ["HBD", AssetOperation.ClaimInterest],
    ["HIVE", AssetOperation.Transfer]
  ])("reads the account again after %s %s", (asset, operation) => {
    expect(succeed(asset, operation)).toContainEqual(QueryKeys.accounts.full("alice"));
  });

  it("reads the withdraw routes again after one was set", () => {
    const keys = succeed("HP", AssetOperation.WithdrawRoutes);
    expect(keys).toContainEqual(QueryKeys.wallet.withdrawRoutes("alice"));
    expect(keys).toContainEqual(QueryKeys.assets.hiveWithdrawalRoutes("alice"));
  });

  it("reads the delegations of both sides again after HP was delegated", () => {
    const keys = succeed("HP", AssetOperation.Delegate, { from: "alice", to: "bob" });
    for (const key of delegationKeys("alice", "bob")) expect(keys).toContainEqual(key);
    for (const name of ["alice", "bob"]) expect(keys).toContainEqual(QueryKeys.accounts.full(name));
  });

  it("does not for a delegated token of the sidechain", () => {
    const keys = succeed("LEO", AssetOperation.Delegate, { from: "alice", to: "bob" });
    expect(keys).not.toContainEqual(QueryKeys.assets.hivePowerDelegates("alice"));
  });

  // Whoever has both accounts here sees the other one on the next page.
  it("reads the balance of the account that got it again", () => {
    const keys = succeed("HIVE", AssetOperation.Transfer, { from: "alice", to: "bob" });
    expect(keys).toContainEqual(QueryKeys.accounts.full("bob"));
    expect(keys).toContainEqual(["ecency-wallets", "asset-info", "bob", "HIVE"]);
    expect(keys).toContainEqual(["wallet", "portfolio", "v2", "bob"]);
  });

  it("reads what can be done with the tokens again: the first savings can be withdrawn", () => {
    expect(succeed("HBD", AssetOperation.TransferToSavings)).toContainEqual(["wallets", "token-operations"]);
  });

  it("reads the balances of the sidechain again after one of its tokens was sent", () => {
    const keys = succeed("LEO", AssetOperation.Transfer, { from: "alice", to: "bob" });
    for (const name of ["alice", "bob"]) {
      expect(keys).toContainEqual(["assets", "hive-engine", "balances", name]);
      expect(keys).toContainEqual(["assets", "hive-engine", "balances-with-usd", name]);
      expect(keys).toContainEqual(["assets", "hive-engine", "LEO", "general-info", name]);
    }
    invalidateQueries.mockReset();
    mockUseBroadcastMutation.mockClear();
    expect(succeed("HIVE", AssetOperation.Transfer).flat()).not.toContain("hive-engine");
  });

  it("leaves them alone for a plain transfer", () => {
    expect(succeed("HIVE", AssetOperation.Transfer)).not.toContainEqual(
      QueryKeys.wallet.savingsWithdraw("alice")
    );
  });
});
