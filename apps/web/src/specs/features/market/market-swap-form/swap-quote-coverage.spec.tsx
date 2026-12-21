import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";

// A swap may only be continued and signed with a quote the order book covers.

const { getHiveEngineOrderBook, hiveBook } = vi.hoisted(() => ({
  getHiveEngineOrderBook: vi.fn(),
  hiveBook: { current: null as unknown }
}));

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getHiveEngineOrderBook,
  getQueryClient: () => ({ fetchQuery: async () => hiveBook.current }),
  getAllHiveEngineTokensQueryOptions: () => ({ queryKey: ["tokens"], queryFn: async () => [] }),
  getHiveEngineTokensBalancesQueryOptions: () => ({ queryKey: ["balances"], queryFn: async () => [] }),
  getHiveEngineTokensMetadataQueryOptions: () => ({ queryKey: ["meta"], queryFn: async () => [] })
}));
vi.mock("@/features/market/market-swap-form/api/currency-rate-query", () => ({
  useCurrencyRateQuery: () => ({ data: undefined })
}));
vi.mock("@/features/market/market-swap-form/sign-methods", () => ({
  SignMethods: ({ disabled }: { disabled: boolean }) => <button disabled={disabled}>sign</button>
}));

import { MarketSwapForm } from "@/features/market/market-swap-form";
import { EngineMarket, EngineMarketRateListener } from "@/features/market/market-swap-form/api/engine";
import { HiveMarket } from "@/features/market/market-swap-form/api/hive";
import { HiveMarketAsset } from "@/features/market/market-swap-form/market-pair";

const level = (hive: number, hbd: number) => ({
  hive: hive * 1000,
  hbd: hbd * 1000,
  created: "",
  order_price: { base: "", quote: "" },
  real_price: `${hbd / hive}`
});
const engineRow = (quantity: string) => ({ quantity, price: "2" });

describe("swap quote coverage", () => {
  beforeEach(() => {
    getHiveEngineOrderBook.mockReset();
    hiveBook.current = { bids: [level(100, 25)], asks: [level(100, 26)], trading: [] };
    vi.mocked(useActiveAccount).mockImplementation(
      () =>
        ({
          activeUser: { username: "alice" },
          username: "alice",
          account: { name: "alice", balance: "5000.000 HIVE", hbd_balance: "5000.000 HBD" }
        }) as unknown as ReturnType<typeof useActiveAccount>
    );
  });

  const mount = async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MarketSwapForm />
      </QueryClientProvider>
    );
    await act(async () => {});
  };
  const [from, to] = [0, 1].map((i) => () => screen.getAllByRole("textbox")[i] as HTMLInputElement);
  const type = (value: string) => fireEvent.change(from(), { target: { value } });
  const next = () => screen.getByRole("button", { name: "market.continue" });

  it("blocks Continue and drops the old quote when the amount outgrows the book", async () => {
    await mount();
    await waitFor(() => expect(from()).toBeEnabled());
    type("100");
    await waitFor(() => expect(next()).toBeEnabled());
    expect(+to().value).toBe(25);
    type("1000");
    expect(next()).toBeDisabled();
    expect(+to().value).toBe(0);
    type("10");
    expect(next()).toBeEnabled();
    expect(+to().value).toBe(2.5);
  });

  it("blocks Continue when there is no book to quote from", async () => {
    hiveBook.current = { bids: [], asks: [], trading: [] };
    await mount();
    await waitFor(() => expect(from()).toBeEnabled());
    type("100");
    expect(next()).toBeDisabled();
  });

  it.each([
    ["is smaller than the amount", () => (hiveBook.current = { bids: [level(1, 1)], asks: [level(1, 1)] })],
    ["is empty", () => (hiveBook.current = { bids: [], asks: [] })],
    ["cannot be read", () => (hiveBook.current = null)]
  ])("refuses to sign a HIVE swap when the fresh book %s", async (_, setBook) => {
    setBook();
    await expect(HiveMarket.getNewAmount("100", HiveMarketAsset.HIVE)).rejects.toThrow("market.invalid-amount");
  });

  it.each([
    ["is smaller than the amount", { buy: [engineRow("10")], sell: [] }],
    ["is empty", { buy: [], sell: [] }]
  ])("refuses to sign an engine swap when the fresh book %s", async (_, book) => {
    getHiveEngineOrderBook.mockResolvedValue(book);
    await expect(EngineMarket.getNewAmount("100", "LEO" as never, "SWAP.HIVE" as never)).rejects.toThrow(
      "market.engine-orderbook-thin"
    );
  });

  it("refuses to sign an engine swap when the book cannot be read", async () => {
    getHiveEngineOrderBook.mockRejectedValue(new Error("down"));
    await expect(EngineMarket.getNewAmount("100", "LEO" as never, "SWAP.HIVE" as never)).rejects.toThrow();
  });

  it("re-quotes an engine swap from a book as deep as the form reads", async () => {
    getHiveEngineOrderBook.mockImplementation(async (_: string, limit: number) => ({
      buy: Array.from({ length: Math.min(limit, 200) }, () => engineRow("1")),
      sell: []
    }));
    const amount = await EngineMarket.getNewAmount("150", "LEO" as never, "SWAP.HIVE" as never);
    expect(+amount).toBe(300);
  });

  it("drops the old engine quote when the book cannot cover the amount", async () => {
    getHiveEngineOrderBook.mockResolvedValue({ buy: [engineRow("10")], sell: [] });
    const setToAmount = vi.fn();
    const props = {
      fromAsset: "LEO" as never,
      toAsset: "SWAP.HIVE" as never,
      setToAmount,
      loading: false,
      setLoading: vi.fn(),
      setInvalidAmount: vi.fn(),
      setTooMuchSlippage: vi.fn()
    };
    const { rerender } = render(<EngineMarketRateListener {...props} amount="10" />);
    await waitFor(() => expect(+setToAmount.mock.lastCall![0]).toBe(20));
    rerender(<EngineMarketRateListener {...props} amount="100" />);
    expect(+setToAmount.mock.lastCall![0]).toBe(0);
  });
});
