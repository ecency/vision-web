import React from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";

// Delegate and power down sign VESTS worked out from HP. The rate must be the
// chain's: with the placeholder the amount is hundreds of times too large.

const m = vi.hoisted(() => {
  const broadcast = () => ({ mutateAsync: vi.fn(), isPending: false });
  return { withdrawVesting: broadcast(), delegate: broadcast(), other: broadcast(), readProps: vi.fn() };
});
vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@/api/sdk-mutations", () => ({
  useTransferMutation: () => m.other,
  useTransferPointMutation: () => m.other,
  useTransferToSavingsMutation: () => m.other,
  useTransferFromSavingsMutation: () => m.other,
  useTransferToVestingMutation: () => m.other,
  useWithdrawVestingMutation: () => m.withdrawVesting,
  useConvertMutation: () => m.other,
  useClaimInterestMutation: () => m.other,
  useDelegateVestingSharesMutation: () => m.delegate,
  useTransferEngineTokenMutation: () => m.other
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getDynamicPropsQueryOptions: () => ({ queryKey: ["dynamic-props"], queryFn: m.readProps })
}));
vi.mock("@/features/wallet/utils/invalidate-wallet-queries", () => ({ invalidateWalletQueries: vi.fn() }));
vi.mock("@/api/rc-shortfall-report", () => ({ reportRcRejection: vi.fn() }));

import { useSignTransfer } from "@/api/mutations/sign-transfer";

function mount(mode: "delegate" | "power-down") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useSignTransfer(mode, "HP"), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  }).result;
}

describe("useSignTransfer: HP rate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" }
    } as unknown as ReturnType<typeof useActiveAccount>);
  });

  it.each([
    ["delegate", "cannot be read", () => Promise.reject(new Error("node down"))],
    ["power-down", "cannot be read", () => Promise.reject(new Error("node down"))],
    ["delegate", "has no rate", () => Promise.resolve({ hivePerMVests: 0 })],
    ["power-down", "has no rate", () => Promise.resolve({ hivePerMVests: Number.NaN })]
  ] as const)("signs nothing for %s when the chain answer %s", async (mode, _, answer) => {
    m.readProps.mockImplementation(answer);
    const result = mount(mode);
    await act(async () => {
      await result.current.mutateAsync({ to: "bob", amount: "5.000", memo: "" }).catch(() => {});
    });
    expect(m.delegate.mutateAsync).not.toHaveBeenCalled();
    expect(m.withdrawVesting.mutateAsync).not.toHaveBeenCalled();
    await expect(result.current.mutateAsync({ to: "bob", amount: "5.000", memo: "" })).rejects.toThrow(
      "wallet.hp-rate-unavailable"
    );
  });

  it("waits for the rate instead of signing with the placeholder", async () => {
    let answer: (v: unknown) => void = () => {};
    m.readProps.mockImplementation(() => new Promise((r) => (answer = r)));
    const result = mount("delegate");
    let signed: Promise<void> = Promise.resolve();
    act(() => {
      signed = result.current.mutateAsync({ to: "bob", amount: "5.000", memo: "" });
    });
    expect(result.current.isPending).toBe(true); // no second confirmation meanwhile
    await act(async () => {
      answer({ hivePerMVests: 500 });
      await signed;
    });
    expect(m.delegate.mutateAsync).toHaveBeenCalledWith({ delegatee: "bob", vestingShares: "10000.000000 VESTS" });
    expect(result.current.isPending).toBe(false);
  });

  it("stops a power down or a delegation without a rate: 0 is 0 at any rate", async () => {
    m.readProps.mockRejectedValue(new Error("node down"));
    const result = mount("power-down");
    await act(async () => {
      await result.current.mutateAsync({ to: "", amount: "0.000", memo: "" });
    });
    expect(m.withdrawVesting.mutateAsync).toHaveBeenCalledWith({ vestingShares: "0.000000 VESTS" });
  });
});
