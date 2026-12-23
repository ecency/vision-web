import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HiveBarter } from "@/app/market/_components/hive-barter";
import { SwapAmountControl } from "@/features/market/market-swap-form/swap-amount-control";
import { HiveMarketAsset } from "@/features/market/market-swap-form/market-pair";
import { FormControl } from "@/features/ui";
import { renderWithQueryClient } from "@/specs/test-utils";
import { decimalCommaInput, withDecimalPoint } from "@/utils/decimal-point";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" }, username: "alice" })
}));

/** What a browser does with text that is typed or pasted over the selection. */
const insert = (_: string, __?: boolean, text = "") => {
  const input = document.activeElement as HTMLInputElement;
  const [from, to] = [input.selectionStart ?? 0, input.selectionEnd ?? 0];
  const value = input.value.slice(0, from) + text + input.value.slice(to);
  fireEvent.change(input, { target: { value } });
  // A number field has no selection to read or set.
  if (input.type === "text" && input.value === value)
    input.setSelectionRange(from + text.length, from + text.length);
  return true;
};
const at = (input: HTMLInputElement, from: number, to = from) => {
  input.focus();
  input.setSelectionRange(from, to);
};
const type = (input: HTMLInputElement, text: string) => {
  for (const sign of text) {
    const event = createEvent.keyPress(input, { key: sign });
    Object.defineProperty(event, "which", { value: sign.charCodeAt(0) });
    fireEvent(input, event);
    if (!event.defaultPrevented) insert("", false, sign);
  }
};
const paste = (input: HTMLInputElement, text: string) => {
  const event = createEvent.paste(input, { clipboardData: { getData: () => text } });
  fireEvent(input, event);
  if (!event.defaultPrevented) insert("", false, text);
};

beforeEach(() => {
  document.execCommand = vi.fn(insert) as never;
});
afterEach(cleanup);

function Amount({ start = "" }) {
  const [value, setValue] = useState(start);
  return (
    <input
      aria-label="amount"
      {...decimalCommaInput}
      value={value}
      onChange={(e) => setValue(withDecimalPoint(e.target.value))}
    />
  );
}

it.each([
  ["1.234", 1, 2, "1.234"],
  ["1234", 1, 1, "1.234"],
  ["12.345", 2, 3, "12.345"],
  ["1234", 4, 4, "1234."],
  ["1234", 0, 4, "0."]
])("a comma typed in %j at %i to %i gives %j", (start, from, to, result) => {
  render(<Amount start={start} />);
  const input = screen.getByLabelText("amount") as HTMLInputElement;
  at(input, from, to);
  type(input, ",");
  expect(input.value).toBe(result);
});

it.each([
  ["0,05", "0.05"],
  ["1,234 ", "1234"],
  ["1,234 BEE", "1234"],
  ["1.234,56 €", "1234.56"],
  ["1,234.56", "1234.56"]
])("%j pasted gives %j", (text, result) => {
  render(<Amount start="7" />);
  const input = screen.getByLabelText("amount") as HTMLInputElement;
  at(input, 0, 1);
  paste(input, text);
  expect(input.value).toBe(result);
});

it("a number field of the site takes it, too", () => {
  render(<FormControl type="number" aria-label="amount" defaultValue="" />);
  const input = screen.getByLabelText("amount") as HTMLInputElement;
  input.focus();
  type(input, ",");
  expect(document.execCommand).toHaveBeenLastCalledWith("insertText", false, ".");
  paste(input, "0,05");
  expect(document.execCommand).toHaveBeenLastCalledWith("insertText", false, "0.05");
  vi.mocked(document.execCommand).mockClear();
  paste(input, "0.05");
  expect(document.execCommand).not.toHaveBeenCalled();
});

it("the price and amount of an order at the internal market keep their size", () => {
  const setPrice = vi.fn();
  const props = {
    available: "100",
    peakValue: 1,
    basePeakValue: 1,
    loading: false,
    username: "alice"
  };
  renderWithQueryClient(
    <HiveBarter
      {...(props as object as Parameters<typeof HiveBarter>[0])}
      type={1}
      setPrice={setPrice}
    />
  );
  const amount = screen.getAllByPlaceholderText("0.0")[1] as HTMLInputElement;
  fireEvent.change(amount, { target: { value: "12.345" } });
  at(amount, 2, 3);
  type(amount, ",");
  expect(amount.value).toBe("12.345");
});

function Swap({ start = "", asset = HiveMarketAsset.HIVE as string, precision = 3 }) {
  const [value, setValue] = useState(start);
  return (
    <SwapAmountControl
      value={value}
      setValue={setValue}
      labelKey="market.from"
      asset={asset as HiveMarketAsset}
      availableAssets={[asset as HiveMarketAsset]}
      precision={precision}
      setAsset={vi.fn()}
      balance=""
      usdRate={1}
      disabled={false}
    />
  );
}

it.each([
  ["1234.5", 5, 7, ",7", "1,234.7"],
  ["5000", 0, 5, ",5", "0.5"],
  ["12.5", 2, 3, ",", "12.5"]
])("a swap of %s, %i to %i replaced by %j, is %j", (start, from, to, text, result) => {
  renderWithQueryClient(<Swap start={start} />);
  const input = screen.getByPlaceholderText("0.000") as HTMLInputElement;
  at(input, from, to);
  type(input, text);
  expect(input.value).toBe(result);
});

it.each([
  ["123456", 6, 6, "5", "1,234,556"],
  ["12345", 3, 4, "1000", "12,100,045"],
  ["5000", 0, 5, "0,05", "0.05"],
  ["5000", 0, 5, "1,234,567", "1,234,567"]
])("a swap of %s with %i to %i replaced by a pasted %j is %j", (start, from, to, text, result) => {
  renderWithQueryClient(<Swap start={start} />);
  const input = screen.getByPlaceholderText("0.000") as HTMLInputElement;
  at(input, from, to);
  paste(input, text);
  expect(input.value).toBe(result);
});

it("a token without decimals: what follows the point does not join the whole number", () => {
  renderWithQueryClient(<Swap precision={0} />);
  const input = screen.getByPlaceholderText("0.000") as HTMLInputElement;
  at(input, 0);
  type(input, "5,55");
  expect(input.value).toBe("5.");
});
