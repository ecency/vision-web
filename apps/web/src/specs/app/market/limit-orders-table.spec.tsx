import { expect, it, vi } from "vitest";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { Orders } from "@/app/market/limit/_components/orders";

// A partly filled order: order_price keeps the size it was placed with.
const left = { created: "2026-01-01T00:00:00", hive: 10000, hbd: 3000, real_price: "0.3" };

it.each([
  ["buy", 1, { base: "30.000 HBD", quote: "100.000 HIVE" }],
  ["sell", 2, { base: "100.000 HIVE", quote: "30.000 HBD" }]
] as const)("shows and hands over what is left of a %s order", (_, type, order_price) => {
  const onPriceClick = vi.fn();
  render(<Orders type={type} loading={false} data={[{ ...left, order_price }]} onPriceClick={onPriceClick} />);
  expect(screen.getByText("10.000")).toBeTruthy();
  fireEvent.click(screen.getByText("0.300000"));
  const { key1, key2, key3 } = onPriceClick.mock.calls[0][0];
  expect([+key1, +key2, +key3]).toEqual([0.3, 10, 3]);
});

it("hands over the price with every decimal", () => {
  const onPriceClick = vi.fn();
  const order = {
    ...left,
    real_price: "0.06543219",
    order_price: { base: "100.000 HIVE", quote: "6.543 HBD" }
  };
  render(<Orders type={2} loading={false} data={[order]} onPriceClick={onPriceClick} />);
  fireEvent.click(screen.getByText("0.065432"));
  expect(+onPriceClick.mock.calls[0][0].price).toBe(0.06543219);
});
