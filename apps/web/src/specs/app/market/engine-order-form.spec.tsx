import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Decimal from "decimal.js";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));

import { EngineOrderForm } from "@/app/market/limit/_engine/order-form";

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
});
