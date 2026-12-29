import React from "react";
import { screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@/features/market/market-swap-form/api/currency-rate-query", () => ({
  useCurrencyRateQuery: () => ({ isFetching: false, isError: true, data: rates.known })
}));

const rates = vi.hoisted(() => ({ known: undefined as number[] | undefined }));

import { MarketInfo } from "@/features/market/market-swap-form/market-info";
import { HiveMarketAsset } from "@/features/market/market-swap-form/market-pair";

describe("the rate of a swap", () => {
  it.each([
    [0.25, "1 HIVE = 0.250 HBD"],
    // Not read yet, or not to be had: nobody gives HIVE away.
    [0, "1 HIVE = - HBD"]
  ])("%s is shown as %s", (marketRate, text) => {
    renderWithQueryClient(
      <MarketInfo
        className=""
        marketRate={marketRate}
        usdFromMarketRate={0}
        fromAsset={HiveMarketAsset.HIVE}
        toAsset={HiveMarketAsset.HBD}
      />
    );
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each([
    ["has its value also when reading that again fails", [0.25, 1], 1],
    ["has no value when that could not be read", undefined, 0]
  ])("%s", (_, known, shown) => {
    rates.known = known;
    renderWithQueryClient(
      <MarketInfo
        className=""
        marketRate={0.25}
        usdFromMarketRate={0.25}
        fromAsset={HiveMarketAsset.HIVE}
        toAsset={HiveMarketAsset.HBD}
      />
    );
    expect(screen.queryAllByText(/\(0\.25/)).toHaveLength(shown);
  });
});
