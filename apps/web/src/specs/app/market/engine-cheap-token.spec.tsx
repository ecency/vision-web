import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { expect, it, vi } from "vitest";
import type {
  HiveEngineOpenOrder,
  HiveEngineOrderBookEntry,
  HiveEngineTokenInfo,
  HiveEngineTradeHistoryEntry
} from "@/entities";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));

import { EngineOrderBook } from "@/app/market/limit/_engine/order-book";
import { EngineOpenOrders } from "@/app/market/limit/_engine/open-orders";
import { EngineTradeHistory } from "@/app/market/limit/_engine/trade-history";
import { EngineMarketSummary } from "@/app/market/limit/_engine/market-summary";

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
