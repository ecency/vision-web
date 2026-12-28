import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { HiveBarter } from "@/app/market/_components/hive-barter";
import { Orders } from "@/app/market/limit/_components/orders";

// The order that is signed is built from amount and total, so both must always
// belong to the price the form shows.

const dialog = vi.fn();
vi.mock("@/features/shared/buy-sell-hive", () => ({
  BuySellHiveDialog: (props: { values: unknown }) => {
    dialog(props.values);
    return null;
  }
}));

type Props = React.ComponentProps<typeof HiveBarter>;
const base: Props = {
  type: 2,
  available: "1000.000 HIVE",
  username: "alice",
  peakValue: 0.1,
  basePeakValue: 0.1,
  loading: false,
  onClickPeakValue: vi.fn(),
  onTransactionSuccess: vi.fn()
};

const inputs = () => screen.getAllByRole("textbox") as HTMLInputElement[];
const values = () => inputs().map((i) => +i.value);
const submit = () => fireEvent.click(screen.getByRole("button", { name: "market.sell" }));

describe("HiveBarter", () => {
  beforeEach(() => dialog.mockClear());

  it("fills amount and total at the price of the clicked order", () => {
    const { rerender } = render(<HiveBarter {...base} />);
    rerender(<HiveBarter {...base} peakValue={0.3} prefilledAmount="100.000 " prefilledTotal={30} />);
    expect(values()).toEqual([0.3, 100, 30]);
    submit();
    expect(dialog).toHaveBeenLastCalledWith({ price: 0.3, amount: 100, total: 30, available: 1000 });
  });

  it("derives the amount from the total at the new price when only a total is given", () => {
    const { rerender } = render(<HiveBarter {...base} />);
    rerender(<HiveBarter {...base} peakValue={0.3} prefilledTotal={30} />);
    expect(values()).toEqual([0.3, 100, 30]);
  });

  it("recomputes the total when only the price changes", () => {
    const { rerender } = render(<HiveBarter {...base} />);
    fireEvent.change(inputs()[1], { target: { value: "50" } });
    expect(values()).toEqual([0.1, 50, 5]);
    rerender(<HiveBarter {...base} peakValue={0.3} />);
    expect(values()).toEqual([0.3, 50, 15]);
  });

  it("totals at the price it shows when more decimals are typed", () => {
    render(<HiveBarter {...base} />);
    fireEvent.change(inputs()[1], { target: { value: "100000" } });
    fireEvent.change(inputs()[0], { target: { value: "0.1234569" } });
    expect(values()).toEqual([0.123456, 100000, 12345.6]);
  });

  // An order only meets the best one of the book at its price or a better one.
  it("asks for a price that fills at the best order", () => {
    const books = [0.06543219, 0.21798765, 0.3];
    const { rerender } = render(<HiveBarter {...base} />);
    for (const best of books) {
      for (const amount of ["100", "7.313", "1234.567"]) {
        rerender(<HiveBarter {...base} key={`buy${best}`} type={1} peakValue={best} basePeakValue={best} />);
        fireEvent.change(inputs()[1], { target: { value: amount } });
        let [, sold, total] = values();
        expect(total / sold).toBeGreaterThanOrEqual(best);

        rerender(<HiveBarter {...base} key={`sell${best}`} type={2} peakValue={best} basePeakValue={best} />);
        fireEvent.change(inputs()[1], { target: { value: amount } });
        [, sold, total] = values();
        expect(total / sold).toBeLessThanOrEqual(best);
      }
    }
  });

  it("asks for a price that fills when the total is typed", () => {
    const best = 0.0654321;
    const { rerender } = render(
      <HiveBarter {...base} type={1} peakValue={best} basePeakValue={best} />
    );
    fireEvent.change(inputs()[2], { target: { value: "10" } });
    expect(values()[2] / values()[1]).toBeGreaterThanOrEqual(best);

    rerender(<HiveBarter {...base} key="sell" type={2} peakValue={best} basePeakValue={best} />);
    fireEvent.change(inputs()[2], { target: { value: "10" } });
    expect(values()[2] / values()[1]).toBeLessThanOrEqual(best);
  });

  it("does not add to a total that is exact", () => {
    render(<HiveBarter {...base} type={1} />);
    // 0.1 * 3 is 0.30000000000000004 in the browser's own numbers
    fireEvent.change(inputs()[1], { target: { value: "3" } });
    expect(values()).toEqual([0.1, 3, 0.3]);
  });

  it("rounds for the side it is switched to, also at the same price", () => {
    const best = { peakValue: 0.06543219, basePeakValue: 0.06543219 };
    const { rerender } = render(<HiveBarter {...base} {...best} type={1} />);
    fireEvent.change(inputs()[1], { target: { value: "100" } });
    expect(values()).toEqual([0.065433, 100, 6.544]);
    rerender(<HiveBarter {...base} {...best} type={2} />);
    expect(values()).toEqual([0.065432, 100, 6.543]);
  });

  it("orders nothing for a total that buys nothing", () => {
    render(<HiveBarter {...base} type={1} peakValue={2} basePeakValue={2} />);
    const buy = screen.getByRole("button", { name: "market.buy" });
    fireEvent.change(inputs()[2], { target: { value: "0.001" } });
    expect(values()).toEqual([2, 0, 0.001]);
    expect(buy).toBeDisabled();
    fireEvent.change(inputs()[2], { target: { value: "0.002" } });
    expect(values()).toEqual([2, 0.001, 0.002]);
    expect(buy).toBeEnabled();
  });

  it("goes back to the best price with a click, with every decimal", () => {
    const onClickPeakValue = vi.fn();
    render(
      <HiveBarter
        {...base}
        type={1}
        peakValue={0.0654321}
        basePeakValue={0.0654321}
        onClickPeakValue={onClickPeakValue}
      />
    );
    fireEvent.change(inputs()[1], { target: { value: "100" } });
    fireEvent.change(inputs()[0], { target: { value: "0.05" } });
    fireEvent.click(screen.getByRole("button", { name: "0.065433" }));
    expect(+onClickPeakValue.mock.calls[0][0]).toBe(0.0654321);
    expect(values()).toEqual([0.065433, 100, 6.544]);
  });

  it("uses the typed price for an amount picked from the order book", () => {
    const { rerender } = render(<HiveBarter {...base} />);
    fireEvent.change(inputs()[0], { target: { value: "0.5" } });
    rerender(<HiveBarter {...base} prefilledAmount={20} />);
    expect(values()).toEqual([0.5, 20, 10]);
  });
});

it("gets the price of a clicked order with every decimal", () => {
  const onPriceClick = vi.fn();
  const order = {
    created: "2026-01-01T00:00:00",
    hive: 10000,
    hbd: 3000,
    real_price: "0.06543219",
    order_price: { base: "100.000 HIVE", quote: "6.543 HBD" }
  };
  render(<Orders type={2} loading={false} data={[order]} onPriceClick={onPriceClick} />);
  fireEvent.click(screen.getByText("0.065432"));
  expect(+onPriceClick.mock.calls[0][0].price).toBe(0.06543219);
});
