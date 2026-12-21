import { expect, it, vi } from "vitest";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { Orders } from "@/app/market/limit/_components/orders";

it("hands over the HIVE amount of a sell order as a number", () => {
  const onPriceClick = vi.fn();
  const ask = {
    created: "2026-01-01T00:00:00",
    hive: 100000,
    hbd: 30000,
    order_price: { base: "100.000 HIVE", quote: "30.000 HBD" },
    real_price: "0.3"
  };
  render(<Orders type={2} loading={false} data={[ask]} onPriceClick={onPriceClick} />);
  fireEvent.click(screen.getByText("0.300000"));
  expect(+onPriceClick.mock.calls[0][0].key2).toBe(100);
});
