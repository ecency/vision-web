import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { MarketStatistics } from "@/entities";
import { ChartStats } from "@/app/market/limit/_components/chart-stats";

vi.mock("@/features/shared", () => ({ Skeleton: () => null }));

const show = (percent_change?: string) =>
  render(
    <ChartStats
      loading={false}
      data={
        {
          latest: "0.05",
          hbd_volume: "1.000 HBD",
          highest_bid: "0.04",
          lowest_ask: "0.06",
          percent_change
        } as MarketStatistics
      }
    />
  );

it.each([
  ["-50.00000000000000000", "-50.00%", "text-red"],
  ["12.34567890000000000", "+12.35%", "text-green"],
  ["0.00000000000000000", "0.00%", "text-green"]
])("shows how the price changed: %s", (change, text, color) => {
  show(change);
  expect(screen.getByText(text)).toHaveClass(color);
});

it("shows no change that is not known", () => {
  show(undefined);
  expect(screen.queryByText(/[+-]\d|NaN|\(/)).not.toBeInTheDocument();
});
