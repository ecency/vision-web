import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import type { OrdersData } from "@/entities";

vi.mock("@/core/hooks", async () => ({
  useActiveAccount: (await import("@/core/hooks/use-active-account")).useActiveAccount
}));
vi.mock("@/features/ui/util/use-is-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/app/market/advanced/_components/market-advanced-mode-widget", () => ({
  MarketAdvancedModeWidget: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));
vi.mock("@/app/market/_components/hive-barter", () => ({
  HiveBarter: ({ type, basePeakValue }: { type: number; basePeakValue: number }) => (
    <span data-testid={type === 1 ? "ask" : "bid"}>{basePeakValue}</span>
  )
}));

import { TradingFormWidget } from "@/app/market/advanced/_components/trading-form-widget";

const order = (real_price: string) => ({ real_price }) as OrdersData["bids"][number];
const show = (history: OrdersData | null) =>
  render(
    <TradingFormWidget
      buyBalance="1"
      sellBalance="1"
      history={history}
      price={0.2}
      amount={0}
      widgetTypeChanged={vi.fn()}
      onSuccessTrade={vi.fn()}
    />
  );

it("offers the best orders of the book, not the day's low and high", () => {
  vi.mocked(useActiveAccount).mockReturnValue({ username: "alice" } as unknown as ReturnType<
    typeof useActiveAccount
  >);
  show({
    asks: [order("0.20000000"), order("0.21000000")],
    bids: [order("0.19900000"), order("0.19000000")],
    trading: []
  });
  expect(screen.getByTestId("ask")).toHaveTextContent("0.2");
  expect(screen.getByTestId("bid")).toHaveTextContent("0.199");
});

it("offers nothing before the book is there", () => {
  vi.mocked(useActiveAccount).mockReturnValue({ username: "alice" } as unknown as ReturnType<
    typeof useActiveAccount
  >);
  show(null);
  expect(screen.getByTestId("ask")).toHaveTextContent("0");
  expect(screen.getByTestId("bid")).toHaveTextContent("0");
});
