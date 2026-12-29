import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import Decimal from "decimal.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { makeQueryClient } from "@/core/react-query";
import type {
  HiveEngineOpenOrder,
  HiveEngineOrderBookEntry,
  HiveEngineTokenInfo,
  HiveEngineTradeHistoryEntry
} from "@/entities";

const sideChain = vi.hoisted(() => ({
  fails: false,
  balances: [] as { symbol: string; balance: string }[],
  reads: 0,
  openOrders: [] as unknown[],
  order: vi.fn()
}));
vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getHiveEngineTokensMetadataQueryOptions: () => ({
    queryKey: ["metadata"],
    queryFn: async () => [{ symbol: "BEE", precision: 3 }]
  }),
  getHiveEngineTokensBalancesQueryOptions: () => ({
    queryKey: ["balances"],
    queryFn: async () => {
      sideChain.reads++;
      if (sideChain.fails) throw new Error("503");
      return sideChain.balances;
    }
  }),
  getHiveEngineOrderBook: async () => {
    if (sideChain.fails) throw new Error("503");
    return { buy: [], sell: [] };
  },
  getHiveEngineTradeHistory: async () => [],
  getHiveEngineOpenOrders: async () => {
    if (sideChain.fails) throw new Error("503");
    return sideChain.openOrders;
  }
}));
vi.mock("@/features/wallet", () => ({ WalletOperationsDialog: () => null }));
vi.mock("@/api/sdk-mutations", () => ({
  useEngineMarketOrderMutation: () => ({ mutateAsync: sideChain.order, isPending: false })
}));

import { EngineMarketSection } from "@/app/market/limit/_engine";
import { EngineMarketSummary } from "@/app/market/limit/_engine/market-summary";
import { EngineOpenOrders } from "@/app/market/limit/_engine/open-orders";
import { EngineOrderBook } from "@/app/market/limit/_engine/order-book";
import { EngineOrderForm } from "@/app/market/limit/_engine/order-form";
import { EngineTradeHistory } from "@/app/market/limit/_engine/trade-history";

function open(type: "buy" | "sell", available: string, precision = 3, bestPrice = "1.50000000") {
  const onSubmit = vi.fn(async () => {});
  const view = render(
    <EngineOrderForm
      type={type}
      symbol="BEE"
      quoteSymbol="SWAP.HIVE"
      available={available}
      precision={precision}
      bestPrice={bestPrice}
      onSubmit={onSubmit}
    />
  );
  const [price, quantity] = screen.getAllByPlaceholderText("0.00000000") as HTMLInputElement[];
  const submit = screen.getByRole("button", { name: `market.${type}` });
  return { ...view, onSubmit, price, quantity, submit };
}

describe("order form of an engine token", () => {
  it.each([
    ["1.50000000", 3, "6.666"],
    ["1.50000000", 0, "6"],
    ["0.00000700", 8, "1428571.42857142"]
  ])("never asks for more than the balance at %s with %s decimals", (best, precision, amount) => {
    const { price, quantity, submit } = open("buy", "10", precision, best);
    fireEvent.click(screen.getByText("market.engine.use-max"));
    expect(quantity.value).toBe(amount);
    expect(new Decimal(quantity.value).mul(price.value).lte(10)).toBe(true);
    expect(submit).toBeEnabled();
  });

  it("sells all of the balance", () => {
    const { quantity, submit, price } = open("sell", "12.3456", 3);
    fireEvent.click(screen.getByText("market.engine.use-max"));
    expect(quantity.value).toBe("12.345");
    fireEvent.change(price, { target: { value: "1" } });
    expect(submit).toBeEnabled();
  });

  it.each([
    ["buy", "6.667", "6.666"],
    ["sell", "10.001", "10"]
  ] as const)("does not send a %s order above the balance", async (type, above, within) => {
    const { price, quantity, submit, onSubmit } = open(type, "10");
    fireEvent.change(price, { target: { value: "1.5" } });
    fireEvent.change(quantity, { target: { value: above } });
    expect(screen.getByText("market.more-than-balance")).toBeInTheDocument();
    expect(submit).toBeDisabled();
    fireEvent.submit(submit.closest("form")!);
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(quantity, { target: { value: within } });
    expect(screen.queryByText("market.more-than-balance")).toBeNull();
    fireEvent.click(submit);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  });

  it("counts the cost of a buy rounded up, as the side chain locks it", () => {
    const { price, quantity, submit } = open("buy", "0.00000001");
    fireEvent.change(price, { target: { value: "0.00000001" } });
    fireEvent.change(quantity, { target: { value: "1.5" } });
    expect(submit).toBeDisabled();
    fireEvent.change(quantity, { target: { value: "1" } });
    expect(submit).toBeEnabled();
  });
});

const PRICE = "0.00012345";
const row = {
  txId: "1",
  _id: 1,
  id: "1",
  type: "buy",
  price: PRICE,
  quantity: "2",
  total: "0.0002469",
  timestamp: 1
};

describe("prices of an engine token", () => {
  it("shows the price and the total of a cheap token", () => {
    render(
      <EngineOrderBook
        buy={[row as unknown as HiveEngineOrderBookEntry]}
        sell={[]}
        loading={false}
        symbol="TINY"
      />
    );
    expect(screen.getByText(PRICE)).toBeInTheDocument();
    expect(screen.getByText("0.0002469 SWAP.HIVE")).toBeInTheDocument();
  });

  it("shows it in the reader's own orders", () => {
    render(
      <EngineOpenOrders
        orders={[row as unknown as HiveEngineOpenOrder]}
        loading={false}
        symbol="TINY"
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByText(PRICE)).toBeInTheDocument();
    expect(screen.getByText("0.0002469 SWAP.HIVE")).toBeInTheDocument();
  });

  it("shows it in the trades", () => {
    render(
      <EngineTradeHistory
        trades={[row as unknown as HiveEngineTradeHistoryEntry]}
        loading={false}
        symbol="TINY"
      />
    );
    expect(screen.getByText(PRICE)).toBeInTheDocument();
  });

  it("shows it as the last price", () => {
    render(
      <EngineMarketSummary
        token={
          {
            lastPrice: PRICE,
            priceChangePercent: "1%",
            volume: "5"
          } as unknown as HiveEngineTokenInfo
        }
        loading={false}
        symbol="TINY"
      />
    );
    expect(screen.getByText(`${PRICE} SWAP.HIVE`)).toBeInTheDocument();
  });

  it("keeps three decimals for a price that has no more", () => {
    render(
      <EngineOrderBook
        buy={[{ ...row, price: "1234.5" } as unknown as HiveEngineOrderBookEntry]}
        sell={[]}
        loading={false}
        symbol="BIG"
      />
    );
    expect(screen.getByText("1,234.500")).toBeInTheDocument();
  });
});

describe("the balance an order is checked against", () => {
  const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const typeOrder = (type: "buy" | "sell") => {
    const submit = screen.getByRole("button", { name: `market.${type}` });
    const form = submit.closest("form")!;
    const [price, quantity] = form.querySelectorAll("input");
    fireEvent.change(price, { target: { value: "0.5" } });
    fireEvent.change(quantity, { target: { value: "10" } });
    return { submit, form };
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.mocked(useActiveAccount).mockReturnValue({ username: "alice" } as never);
    sideChain.balances = [{ symbol: "SWAP.HIVE", balance: "100" }];
    sideChain.openOrders = [];
    sideChain.fails = false;
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const open = async () => {
    const client = makeQueryClient();
    const page = (symbol?: string) => (
      <QueryClientProvider client={client}>
        {symbol && <EngineMarketSection symbol={symbol} tokensLoading={false} />}
      </QueryClientProvider>
    );
    const { rerender } = render(page("BEE"));
    await tick(100);
    return async (symbol?: string) => {
      rerender(page(symbol));
      await tick(100);
    };
  };

  it("follows an order within seconds", async () => {
    await open();
    expect(typeOrder("sell").submit).toBeDisabled();

    // The side chain carries it out a block later.
    sideChain.order.mockImplementation(async () => {
      setTimeout(() => {
        sideChain.balances = [{ symbol: "BEE", balance: "10" }];
        sideChain.openOrders = [row];
      }, 3000);
    });
    fireEvent.submit(typeOrder("buy").form);
    await tick(9000);
    expect(typeOrder("sell").submit).toBeEnabled();
    expect(screen.getByText("0.0002469 SWAP.HIVE")).toBeInTheDocument();
  });

  it("follows it as well when the user goes on with another token", async () => {
    const show = await open();
    sideChain.order.mockImplementation(async () => {
      setTimeout(() => (sideChain.balances = [{ symbol: "SWAP.HIVE", balance: "1" }]), 3000);
    });
    fireEvent.submit(typeOrder("buy").form);
    await tick(1000);
    await show("LEO");
    expect(typeOrder("buy").submit).toBeEnabled();
    await tick(8000);
    expect(typeOrder("buy").submit).toBeDisabled();
  });

  it("stops asking that often after a while", async () => {
    await open();
    sideChain.order.mockResolvedValue(undefined);
    fireEvent.submit(typeOrder("buy").form);
    await tick(35_000);
    sideChain.reads = 0;
    await tick(60_000);
    expect(sideChain.reads).toBeLessThanOrEqual(3);
  });

  it("lets a deposit be used soon", async () => {
    sideChain.balances = [{ symbol: "BEE", balance: "1" }];
    await open();
    expect(typeOrder("buy").submit).toBeDisabled();
    sideChain.balances = [{ symbol: "SWAP.HIVE", balance: "100" }];
    await tick(21_000);
    expect(typeOrder("buy").submit).toBeEnabled();
  });

  it("is not the one of the last visit", async () => {
    const show = await open();
    await show();
    sideChain.balances = [{ symbol: "SWAP.HIVE", balance: "1" }];
    // Also when that was a moment ago.
    await tick(30_000);
    await show("BEE");
    expect(typeOrder("buy").submit).toBeDisabled();
  });

  it("is nothing for an account that has no token yet", async () => {
    sideChain.balances = [];
    await open();
    expect(document.body.textContent).toContain("market.available: 0.000 SWAP.HIVE");
    expect(typeOrder("sell").submit).toBeDisabled();
  });

  it("does not say that there are no orders while they can not be read", async () => {
    sideChain.fails = true;
    await open();
    await tick(15_000);
    expect(screen.queryByText("market.engine.no-open-orders")).toBeNull();
    expect(screen.queryByText("market.engine.bids")).toBeNull();
    expect(screen.getByText("market.engine-orderbook-unread")).toBeInTheDocument();
    sideChain.fails = false;
    await tick(21_000);
    expect(screen.getByText("market.engine.no-open-orders")).toBeInTheDocument();
    expect(screen.getByText("market.engine.bids")).toBeInTheDocument();
    expect(screen.queryByText("market.engine-orderbook-unread")).toBeNull();
  });

  it("stops nobody while it is not known", async () => {
    sideChain.fails = true;
    await open();
    // The query asks some times more before it gives up.
    await tick(15_000);
    expect(document.body.textContent).toContain("market.available: - SWAP.HIVE");
    expect(screen.getByText("profile-wallet.balance-load-error")).toBeInTheDocument();
    const { submit, form } = typeOrder("sell");
    expect(submit).toBeEnabled();
    expect(screen.queryByText("market.more-than-balance")).toBeNull();
    // All of it is no number then.
    fireEvent.click(within(form).getByText("market.engine.use-max"));
    expect(form.querySelectorAll("input")[1].value).toBe("10");
  });
});
