import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { HiveBarter } from "@/app/market/_components/hive-barter";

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

  it("uses the typed price for an amount picked from the order book", () => {
    const { rerender } = render(<HiveBarter {...base} />);
    fireEvent.change(inputs()[0], { target: { value: "0.5" } });
    rerender(<HiveBarter {...base} prefilledAmount={20} />);
    expect(values()).toEqual([0.5, 20, 10]);
  });
});
