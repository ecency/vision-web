import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";

// A swap may only be continued and signed with a quote the order book covers.

const { getHiveEngineOrderBook, hiveBook, webClient, placeLimitOrder, placeEngineOrder, engineBalances, showError } = vi.hoisted(() => ({
  getHiveEngineOrderBook: vi.fn(),
  hiveBook: { current: null as unknown },
  webClient: { current: null as unknown },
  placeLimitOrder: vi.fn(async () => {}),
  placeEngineOrder: vi.fn(async () => {}),
  engineBalances: { current: [] as unknown[] | null },
  showError: vi.fn()
}));

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getHiveEngineOrderBook,
  getQueryClient: () => webClient.current,
  getMarketStatisticsQueryOptions: () => ({ queryKey: ["ticker"], queryFn: async () => ({ lowest_ask: "0.26" }) }),
  getOrderBookQueryOptions: () => ({ queryKey: ["book"], queryFn: async () => hiveBook.current }),
  getAllHiveEngineTokensQueryOptions: () => ({ queryKey: ["tokens"], queryFn: async () => [] }),
  getHiveEngineTokensBalancesQueryOptions: () => ({ queryKey: ["balances"], queryFn: async () => {
      if (!engineBalances.current) throw new Error("503");
      return engineBalances.current;
    } }),
  getHiveEngineTokensMetadataQueryOptions: () => ({ queryKey: ["meta"], queryFn: async () => [] })
}));
vi.mock("@/features/market/market-swap-form/api/currency-rate-query", () => ({
  useCurrencyRateQuery: () => ({ data: undefined })
}));
vi.mock("@/api/sdk-mutations", () => ({
  useEngineMarketOrderMutation: () => ({ mutateAsync: placeEngineOrder, isPending: false }),
  useLimitOrderCreateMutation: () => ({ mutateAsync: placeLimitOrder, isPending: false })
}));

vi.mock("@/features/shared", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@/features/shared")),
  error: showError
}));

import { MarketSwapFormSuccess } from "@/features/market/market-swap-form/market-swap-form-success";
import { SignMethods } from "@/features/market/market-swap-form/sign-methods";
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
    placeLimitOrder.mockClear();
    placeEngineOrder.mockClear();
    engineBalances.current = [];
    showError.mockClear();
    // The web client serves answers up to a minute old from its cache.
    webClient.current = new QueryClient({ defaultOptions: { queries: { staleTime: 60000, retry: false } } });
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

  it("blocks Continue when a HIVE swap would ask for less than the smallest amount", async () => {
    await mount();
    await waitFor(() => expect(from()).toBeEnabled());
    type("0.004");
    await waitFor(() => expect(next()).toBeEnabled());
    type("0.003"); // 0.00075 HBD
    expect(+to().value).toBe(0);
    expect(next()).toBeDisabled();
  });

  it("says that a balance could not be read, and shows no zero for it", async () => {
    engineBalances.current = null;
    await mount();
    await waitFor(() => expect(from()).toBeEnabled());
    type("6000");
    expect(screen.getByText("market.more-than-balance")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^HIVE/ }));
    fireEvent.click(await screen.findByRole("button", { name: "SWAP.HIVE" }));
    // The query asks once more before it gives up.
    expect(
      await screen.findByText("profile-wallet.balance-load-error", {}, { timeout: 4000 })
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("0 SWAP.HIVE");
    expect(screen.queryByText("market.more-than-balance")).toBeNull();
    expect(next()).toBeDisabled();
  });

  it("blocks Continue when there is no book to quote from", async () => {
    hiveBook.current = { bids: [], asks: [], trading: [] };
    await mount();
    await waitFor(() => expect(from()).toBeEnabled());
    type("100");
    expect(next()).toBeDisabled();
  });

  it("signs a HIVE swap with the book as it is now, not as the form read it", async () => {
    expect(+(await HiveMarket.getNewAmount("100", HiveMarketAsset.HIVE))).toBe(25);
    hiveBook.current = { bids: [level(100, 20)], asks: [level(100, 26)] };
    expect(+(await HiveMarket.getNewAmount("100", HiveMarketAsset.HIVE))).toBe(20);
  });

  it("quotes the price of the level that completes the amount", () => {
    const bids = [level(100, 25), level(1, 0.2), level(1000, 100)];
    const { toAmount } = HiveMarket.processHiveOrderBook(bids, bids, "150", HiveMarketAsset.HIVE);
    expect(+toAmount!).toBeCloseTo(15);
  });

  /** Reviewed at 25 HBD for 100 HIVE, then the book moves before the button is pressed. */
  const signAfter = async (hbd: number, reviewed = 25) => {
    hiveBook.current = { bids: [level(100, reviewed)], asks: [level(100, 26)] };
    await mount();
    await waitFor(() => expect(from()).toBeEnabled());
    type("100");
    await waitFor(() => expect(next()).toBeEnabled());
    fireEvent.click(next());
    hiveBook.current = { bids: [level(100, hbd)], asks: [level(100, 26)] };
    fireEvent.click(swap());
  };
  const swap = () => screen.getByRole("button", { name: "market.swap-title" });
  const refused = async () => {
    await waitFor(() => expect(showError).toHaveBeenCalledWith("market.quote-changed"));
    // What the form does with the new amount afterwards counts as well.
    await waitFor(() => expect(swap()).toBeEnabled());
    await act(async () => {});
  };

  it("shows a HIVE quote that got worse again instead of signing it", async () => {
    await signAfter(20);
    await refused();
    expect(+to().value).toBe(20);
    expect(placeLimitOrder).not.toHaveBeenCalled();
    // Confirmed at that price.
    fireEvent.click(swap());
    await waitFor(() =>
      expect(placeLimitOrder).toHaveBeenLastCalledWith(
        expect.objectContaining({ amountToSell: "100.000 HIVE", minToReceive: "20.000 HBD" })
      )
    );
  });

  it("lets an engine quote that got worse be confirmed at the new price", async () => {
    engineBalances.current = [{ symbol: "LEO", balance: "100" }];
    getHiveEngineOrderBook.mockResolvedValue(bids(["100", "2"]));
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: /^HIVE/ }));
    fireEvent.click(await screen.findByRole("button", { name: "LEO" }));
    await waitFor(() => expect(from()).toBeEnabled());
    type("10");
    await waitFor(() => expect(+to().value).toBe(20));
    await waitFor(() => expect(next()).toBeEnabled());
    fireEvent.click(next());
    getHiveEngineOrderBook.mockResolvedValue(bids(["100", "1.5"]));
    fireEvent.click(swap());
    await refused();
    expect(+to().value).toBe(15);
    expect(placeEngineOrder).not.toHaveBeenCalled();
    fireEvent.click(swap());
    await waitFor(() => expect(placeEngineOrder).toHaveBeenCalledWith(expect.objectContaining({ price: "1.50000000" })));
  });

  it("signs a HIVE quote that got better, and shows what was signed", async () => {
    await signAfter(25.5);
    await waitFor(() => expect(+to().value).toBe(25.5));
    expect(placeLimitOrder).toHaveBeenLastCalledWith(
      expect.objectContaining({ amountToSell: "100.000 HIVE", minToReceive: "25.500 HBD" })
    );
  });

  it("does not stop for a change that the signed amount does not show", async () => {
    await signAfter(25.0001, 25.0009);
    await waitFor(() =>
      expect(placeLimitOrder).toHaveBeenLastCalledWith(expect.objectContaining({ minToReceive: "25.000 HBD" }))
    );
  });

  it("keeps the swapped amount on the success screen when the book changes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await mount();
      await waitFor(() => expect(from()).toBeEnabled());
      type("100");
      await waitFor(() => expect(next()).toBeEnabled());
      fireEvent.click(next());
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "market.swap-title" })));
      hiveBook.current = { bids: [level(1, 0.25)], asks: [level(1, 0.26)] };
      await act(async () => {
        await vi.advanceTimersByTimeAsync(61000);
      });
      expect(+to().value).toBe(25);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores an engine book that arrives after the pair was left", async () => {
    let answer: (book: unknown) => void = () => {};
    getHiveEngineOrderBook.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const setOrderBookState = vi.fn();
    const { unmount } = render(
      <EngineMarketRateListener
        fromAsset={"LEO" as never}
        toAsset={"SWAP.HIVE" as never}
        amount="10"
        setToAmount={vi.fn()}
        loading={false}
        setLoading={vi.fn()}
        setInvalidAmount={vi.fn()}
        setTooMuchSlippage={vi.fn()}
        setOrderBookState={setOrderBookState}
      />
    );
    unmount();
    setOrderBookState.mockClear();
    await act(async () => answer({ buy: [], sell: [] }));
    expect(setOrderBookState).not.toHaveBeenCalled();
  });

  it.each([
    [
      "is smaller than the amount",
      () => (hiveBook.current = { bids: [level(1, 1)], asks: [level(1, 1)] }),
      "market.invalid-amount"
    ],
    ["is empty", () => (hiveBook.current = { bids: [], asks: [] }), "market.engine-orderbook-empty"],
    ["cannot be read", () => (hiveBook.current = null), "market.engine-orderbook-empty"]
  ])("refuses to sign a HIVE swap when the fresh book %s", async (_, setBook, reason) => {
    setBook();
    await expect(HiveMarket.getNewAmount("100", HiveMarketAsset.HIVE)).rejects.toThrow(reason);
  });

  it.each([
    ["is smaller than the amount", { buy: [engineRow("10")], sell: [] }],
    ["is empty", { buy: [], sell: [] }]
  ])("refuses to sign an engine swap when the fresh book %s", async (_, book) => {
    getHiveEngineOrderBook.mockResolvedValue(book);
    await expect(EngineMarket.getNewQuote("100", "LEO" as never, "SWAP.HIVE" as never)).rejects.toThrow(
      "market.engine-orderbook-thin"
    );
  });

  it("refuses to sign an engine swap when the book cannot be read", async () => {
    getHiveEngineOrderBook.mockRejectedValue(new Error("down"));
    await expect(EngineMarket.getNewQuote("100", "LEO" as never, "SWAP.HIVE" as never)).rejects.toThrow(
      "market.engine-orderbook-unread"
    );
  });

  describe("an engine book that is asked for every ten seconds", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());
    const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    const show = () => {
      const setToAmount = vi.fn();
      const setOrderBookState = vi.fn();
      render(
        <EngineMarketRateListener
          fromAsset={"LEO" as never}
          toAsset={"SWAP.HIVE" as never}
          amount="10"
          setToAmount={setToAmount}
          loading={false}
          setLoading={vi.fn()}
          setInvalidAmount={vi.fn()}
          setTooMuchSlippage={vi.fn()}
          setOrderBookState={setOrderBookState}
        />
      );
      return {
        amount: () => +setToAmount.mock.lastCall![0],
        state: () => setOrderBookState.mock.lastCall![0],
        states: () => setOrderBookState.mock.calls.flat()
      };
    };

    it("stays when one of the later reads fails, without a message", async () => {
      getHiveEngineOrderBook.mockResolvedValue({ buy: [engineRow("10")], sell: [] });
      const form = show();
      await pass(100);
      expect([form.amount(), form.state()]).toEqual([20, "ok"]);
      getHiveEngineOrderBook.mockRejectedValue(new Error("503"));
      await pass(10_000);
      expect([form.amount(), form.state()]).toEqual([20, "ok"]);
      expect(showError).not.toHaveBeenCalled();
    });

    it("is not called empty while it could not be read, and is used when it can", async () => {
      getHiveEngineOrderBook.mockRejectedValue(new Error("503"));
      const form = show();
      await pass(100);
      expect([form.amount(), form.state()]).toEqual([0, "unread"]);
      getHiveEngineOrderBook.mockResolvedValue({ buy: [engineRow("10")], sell: [] });
      await pass(10_000);
      expect([form.amount(), form.state()]).toEqual([20, "ok"]);
      expect(form.states()).not.toContain("empty");
    });
  });

  it("re-quotes an engine swap from a book as deep as the form reads", async () => {
    getHiveEngineOrderBook.mockImplementation(async (_: string, limit: number) => ({
      buy: Array.from({ length: Math.min(limit, 200) }, () => engineRow("1")),
      sell: []
    }));
    const { toAmount } = await EngineMarket.getNewQuote("150", "LEO" as never, "SWAP.HIVE" as never);
    expect(+toAmount).toBe(300);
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

  const bids = (...rows: [string, string][]) => ({
    buy: rows.map(([quantity, price]) => ({ quantity, price })),
    sell: []
  });
  const asks = (...rows: [string, string][]) => ({
    buy: [],
    sell: rows.map(([quantity, price]) => ({ quantity, price }))
  });
  const quote = (from: string, fromAsset: string, toAsset: string) =>
    EngineMarket.getNewQuote(from, fromAsset as never, toAsset as never, 8);

  it("quotes an engine sell with the worst bid it reaches", async () => {
    getHiveEngineOrderBook.mockResolvedValue(bids(["10", "1.0"], ["10", "0.9"], ["10", "0.5"]));
    const { toAmount, limitPrice } = await quote("20", "LEO", "SWAP.HIVE");
    expect([+toAmount, +limitPrice]).toEqual([19, 0.9]);
  });

  it("quotes an engine buy at the worst ask it reaches, never above the entered amount", async () => {
    // 20 tokens at 1.1 could take 22 if the cheaper asks are gone by then.
    getHiveEngineOrderBook.mockResolvedValue(asks(["10", "1.0"], ["10", "1.1"], ["10", "2"]));
    const { toAmount, limitPrice } = await quote("21", "SWAP.HIVE", "LEO");
    expect(+limitPrice).toBe(1.1);
    expect(+toAmount * +limitPrice).toBeLessThanOrEqual(21);
    expect(+toAmount).toBeCloseTo(19.0909, 3);
  });

  it("stays at a cheaper level when a dear one would buy less", async () => {
    getHiveEngineOrderBook.mockResolvedValue(asks(["1", "1"], ["1", "10"]));
    const { toAmount, limitPrice } = await quote("2", "SWAP.HIVE", "LEO");
    expect([+toAmount, +limitPrice]).toEqual([1, 1]);
    // The order cannot fill at 10, so there is no slippage to warn about.
    const book = asks(["1", "1"], ["1", "10"]).sell as never;
    const { tooMuchSlippage } = EngineMarket.processOrderBook(
      [],
      book,
      "2",
      "SWAP.HIVE" as never,
      "LEO" as never,
      8
    );
    expect(tooMuchSlippage).toBe(false);
  });

  // What a buy costs is known only once it is matched: the entered amount is its limit.
  it.each([
    ["SWAP.HIVE", "LEO", "market.swapped-up-to"],
    ["LEO", "SWAP.HIVE", "21 LEO"],
    ["HIVE", "HBD", "21 HIVE"]
  ])("tells what a swap of %s for %s spent", (fromAsset, toAsset, text) => {
    render(<MarketSwapFormSuccess from="21" to="19" fromAsset={fromAsset} toAsset={toAsset} onReset={vi.fn()} />);
    expect(screen.getByText(text)).toBeTruthy();
  });

  const mountSign = (toAmount: string) => {
    const props = { onSuccess: vi.fn(), onQuoteChanged: vi.fn() };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SignMethods
          disabled={false}
          asset={"LEO" as never}
          toAsset={"SWAP.HIVE" as never}
          loading={false}
          setLoading={vi.fn()}
          fromAmount="20"
          toAmount={toAmount}
          marketRate={1}
          engineTokenPrecision={8}
          {...props}
        />
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "market.swap-title" }));
    return props;
  };

  it("shows a worse engine quote again instead of signing it", async () => {
    placeEngineOrder.mockClear();
    showError.mockClear();
    getHiveEngineOrderBook.mockResolvedValue(bids(["10", "1.0"], ["10", "0.8"]));
    const { onSuccess, onQuoteChanged } = mountSign("19.00000000");
    await waitFor(() => expect(onQuoteChanged).toHaveBeenCalledWith("18.00000000"));
    expect(showError).toHaveBeenCalledWith("market.quote-changed");
    expect(placeEngineOrder).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it.each([
    ["the same", "18.00000000"],
    ["a better", "17.00000000"]
  ])("signs %s engine quote at its worst level", async (_, reviewed) => {
    placeEngineOrder.mockClear();
    getHiveEngineOrderBook.mockResolvedValue(bids(["10", "1.0"], ["10", "0.8"]));
    const { onSuccess, onQuoteChanged } = mountSign(reviewed);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("18.00000000"));
    expect(placeEngineOrder).toHaveBeenCalledWith({
      action: "sell",
      symbol: "LEO",
      quantity: "20.00000000",
      price: "0.80000000"
    });
    expect(onQuoteChanged).not.toHaveBeenCalled();
  });
});
