import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { renderWithQueryClient } from "@/specs/test-utils";

const later = <T,>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 300));
vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => {
  const level = { hive: 1e9, hbd: 2e8, real_price: "0.2" };
  return {
    ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
    getMarketStatisticsQueryOptions: () => ({
      queryKey: ["ticker"],
      queryFn: async () => ({ lowest_ask: "0.2" })
    }),
    getOrderBookQueryOptions: () => ({
      queryKey: ["book"],
      queryFn: () => later({ bids: [level], asks: [level] })
    }),
    getAllHiveEngineTokensQueryOptions: () => ({ queryKey: ["tokens"], queryFn: async () => [] }),
    getHiveEngineTokensBalancesQueryOptions: () => ({
      queryKey: ["balances"],
      queryFn: async () => []
    }),
    getHiveEngineTokensMetadataQueryOptions: () => ({
      queryKey: ["meta"],
      queryFn: async () => []
    }),
    getCurrencyTokenRate: async () => 0.05
  };
});
vi.mock("@/api/sdk-mutations", () => ({
  useLimitOrderCreateMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useEngineMarketOrderMutation: () => ({ mutateAsync: vi.fn(), isPending: false })
}));

import { MarketSwapForm } from "@/features/market";

const amount = () => screen.getAllByPlaceholderText("0.000")[0] as HTMLInputElement;
const wait = async (ms: number, each?: () => void) => {
  for (let i = 0; i < ms / 100; i++) {
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    each?.();
  }
};

describe("swap form while the order book is read again", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(useActiveAccount).mockReturnValue({
      username: "alice",
      activeUser: { username: "alice" },
      account: { name: "alice", balance: "5000.000 HIVE", hbd_balance: "10.000 HBD" }
    } as unknown as ReturnType<typeof useActiveAccount>);
  });
  afterEach(() => void vi.useRealTimers());

  it("keeps the field one is typing in, only going on waits", async () => {
    renderWithQueryClient(<MarketSwapForm />);
    await wait(2000);
    amount().focus();
    fireEvent.change(amount(), { target: { value: "10" } });
    await wait(500);

    const next = () => screen.getByRole("button", { name: "market.continue" });
    expect(next()).toBeEnabled();
    let waited = 0;
    // Up to a moment before it is read again, in one go: a step costs the processor as much as a render.
    await act(async () => void (await vi.advanceTimersByTimeAsync(56_000)));
    await wait(5000, () => {
      expect(amount()).toBeEnabled();
      if ((next() as HTMLButtonElement).disabled) waited++;
    });
    expect(waited).toBeGreaterThan(0);
    expect(amount()).toHaveFocus();
    expect(next()).toBeEnabled();
  });
});
