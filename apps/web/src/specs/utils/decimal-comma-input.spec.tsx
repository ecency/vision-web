import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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
  ["1234", 0, 4, "0."],
  ["12.5", 4, 4, "12.5"],
  ["0.", 2, 2, "0."]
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
  ["0,05 SWAP.HIVE", "0.05"],
  ["SWAP.HIVE 0,05", "0.05"],
  ["0,05.", "0.05"],
  ["Send 0,05, thanks", "0.05"],
  ["12,50.", "12.50"],
  ["0,05 0,06", "0.05"],
  ["1,5\t2,5", "1.5"],
  ["1.234,56.", "1234.56"],
  ["1 234 567,5", "1234567.5"],
  ["1'234,50", "1234.50"],
  ["3SPEAK 0,05", "0.05"],
  ["Invoice 17, 0,05 HIVE", "0.05"],
  ["3\t250,00", "250.00"],
  ["14:05 100,50", "100.50"],
  ["24h: 0,05 HIVE", "0.05"],
  ["1.234,56 SWAP.HIVE", "1234.56"],
  ["12,5\u00a0USDT.e, for all", "12.5"],
  ["1.234,56 €", "1234.56"],
  ["1,234.56", "1234.56"]
])("%j pasted gives %j", (text, result) => {
  render(<Amount start="7" />);
  const input = screen.getByLabelText("amount") as HTMLInputElement;
  at(input, 0, 1);
  paste(input, text);
  expect(input.value).toBe(result);
});

it("three digits behind a pasted comma are decimals for a reader who writes them so", () => {
  render(<Amount start="" />);
  const input = screen.getByLabelText("amount") as HTMLInputElement;
  vi.spyOn(Number.prototype, "toLocaleString").mockReturnValue("1,5");
  paste(input, "12,345");
  expect(input.value).toBe("12.345");
  at(input, 0, 6);
  paste(input, "1,234,567");
  expect(input.value).toBe("1234567");
  vi.mocked(Number.prototype.toLocaleString).mockRestore();
});

it("but not in a field that groups the thousands itself", () => {
  renderWithQueryClient(<Swap />);
  const input = screen.getByPlaceholderText("0.000") as HTMLInputElement;
  vi.spyOn(Number.prototype, "toLocaleString").mockReturnValue("1,5");
  paste(input, "12,345");
  expect(input.value).toBe("12,345");
  vi.mocked(Number.prototype.toLocaleString).mockRestore();
});

/**
 * A number field as the browsers have it, which jsdom does not: `reads` tells the number in the
 * text that is seen, null for a mistake; `takes` what is left of a typed text.
 */
const FIREFOX = {
  takes: (text: string) => text,
  reads: (seen: string) =>
    /^\d+\.?\d*$|^\.\d+$/.test(seen)
      ? seen.replace(/\.$/, "")
      : /^\d{1,3}(,\d{3})+$/.test(seen)
        ? seen.replace(/,/g, "")
        : null
};
const BROWSERS = {
  "Chromium in English": {
    takes: (text: string, seen: string) =>
      seen.includes(".") ? text.replace(/[.,]/g, "") : text.replace(/,/g, ""),
    reads: (seen: string) => (/^\d+\.?\d*$|^\.\d+$/.test(seen) ? seen.replace(/\.$/, "") : null)
  },
  "Chromium in German": {
    takes: (text: string, seen: string) => (seen.includes(",") ? text.replace(/[.,]/g, "") : text),
    reads: (seen: string) => {
      const plain = /^\d{1,3}(\.\d{3})+(,\d*)?$/.test(seen) ? seen.replace(/\./g, "") : seen;
      return /^\d+,?\d*$|^,\d+$/.test(plain) ? plain.replace(/,$/, "").replace(",", ".") : null;
    }
  },
  "Chromium in Persian": {
    takes: (text: string, seen: string) =>
      seen.includes(".") ? text.replace(/[.,]/g, "") : text.replace(/,/g, ""),
    reads: (seen: string) => (/^\d+$|^\d*\.\d+$/.test(seen) ? seen : null)
  },
  "Firefox in English": FIREFOX,
  // It reads the language of the page first.
  "Firefox in German, the page in English": FIREFOX
};

function numberField(name: keyof typeof BROWSERS, start: string, onValue: (value: string) => void) {
  const { takes, reads } = BROWSERS[name];
  render(
    <FormControl type="number" aria-label="amount" onChange={(e) => onValue(e.target.value)} />
  );
  const input = screen.getByLabelText("amount") as HTMLInputElement;
  let [seen, caret] = [start, start.length];
  const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  Object.defineProperty(input, "validity", {
    get: () => ({ badInput: !!seen && reads(seen) === null })
  });
  // The events of a keyboard app come after the handler that caused them.
  let waiting: Event[] | undefined;
  const change = (data: string | null) => {
    native.call(input, reads(seen) ?? "");
    const event = new InputEvent("input", { data, bubbles: true });
    if (waiting) waiting.push(event);
    else fireEvent(input, event);
  };
  document.execCommand = vi.fn((command: string, _?: boolean, text = "") => {
    if (command === "delete") {
      seen = seen.slice(0, caret - 1) + seen.slice(caret);
      caret -= 1;
      change(null);
      return true;
    }
    const taken = takes(text, seen);
    seen = seen.slice(0, caret) + taken + seen.slice(caret);
    caret += taken.length;
    if (taken) change(taken);
    return true;
  }) as never;
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
    name.startsWith("Firefox")
      ? "Mozilla/5.0 Gecko/20100101 Firefox/150.0"
      : "Mozilla/5.0 Chrome/148.0"
  );
  vi.spyOn(Number.prototype, "toLocaleString").mockReturnValue(
    name.includes("in German") ? "1,5" : "1.5"
  );
  return {
    /** Puts a text in at once, which jsdom has no event for. */
    commit: (text: string, type = "textInput") => {
      const events = (waiting = [] as Event[]);
      const event = {
        data: text,
        currentTarget: input,
        nativeEvent: { type },
        preventDefault() {}
      };
      decimalCommaInput.onBeforeInput(event as never);
      waiting = undefined;
      events.forEach((e) => fireEvent(input, e));
    },
    shown: () => seen,
    moveTo: (at: number) => void (caret = at),
    type: (text: string) => {
      for (const sign of text) {
        const event = createEvent.keyPress(input, { key: sign });
        Object.defineProperty(event, "which", { value: sign.charCodeAt(0) });
        fireEvent(input, event);
        if (!event.defaultPrevented) document.execCommand("insertText", false, sign);
      }
    },
    paste: (text: string) => {
      const event = createEvent.paste(input, { clipboardData: { getData: () => text } });
      fireEvent(input, event);
      if (!event.defaultPrevented) document.execCommand("insertText", false, text);
    }
  };
}

describe.each(Object.keys(BROWSERS) as (keyof typeof BROWSERS)[])(
  "a number field in %s",
  (name) => {
    const german = name.includes("in German");
    it.each([
      ["12,5", 12.5],
      ["0,05", 0.05],
      [",5", 0.5],
      ["0,,5", 0.5],
      ["7", 7]
    ])("%j typed is %d", (text, number) => {
      const onValue = vi.fn();
      numberField(name, "", onValue).type(text);
      expect(+onValue.mock.lastCall![0]).toBe(number);
    });

    it("a comma typed between the digits is a decimal sign, too", () => {
      const onValue = vi.fn();
      const field = numberField(name, "1234", onValue);
      field.moveTo(1);
      field.type(",");
      expect(+onValue.mock.lastCall![0]).toBe(1.234);
    });

    it.each([
      ["0,05", 0.05],
      ["1.234,56 EUR", 1234.56],
      ["1,234.5", 1234.5],
      ["1,234,567", 1234567],
      ["0,05 SWAP.HIVE", 0.05],
      ["0,05.", 0.05],
      ["0,05 0,06", 0.05],
      // A German page writes it like that, an English one groups the thousands.
      ["12,345", german ? 12.345 : 12345]
    ])("%j pasted is %d", (text, number) => {
      const onValue = vi.fn();
      numberField(name, "", onValue).paste(text);
      expect(+onValue.mock.lastCall![0]).toBe(number);
    });

    it.each([
      ["0,05", 0.05],
      ["0,123", 0.123],
      ["1.234,5", 1234.5],
      ["12,345", german ? 12.345 : 12345]
    ])("%j put in at once by a keyboard app is %d", (text, number) => {
      const onValue = vi.fn();
      numberField(name, "", onValue).commit(text);
      expect(+onValue.mock.lastCall![0]).toBe(number);
    });

    it("a dropped number does not go to the field that was used before", () => {
      const field = numberField(name, "", vi.fn());
      render(<input aria-label="memo" />);
      screen.getByLabelText("memo").focus();
      field.commit("0,05");
      expect(document.activeElement).toBe(screen.getByLabelText("amount"));
    });

    it("a comma typed with a keyboard app leaves nothing else behind", () => {
      const onValue = vi.fn();
      const field = numberField(name, "12", onValue);
      field.commit(",");
      field.type("5");
      expect(onValue.mock.lastCall![0]).toBe("12.5");
    });

    it("a comma takes nothing away from what is no number", () => {
      const field = numberField(name, "1..2", vi.fn());
      field.type(",");
      expect(field.shown()).toBe("1..2");
      field.paste("0,5");
      expect(field.shown()).toMatch(/^1\.\.20?[.,]?5$/);
    });

    it("what an input method has put in already does not come twice", () => {
      numberField(name, "", vi.fn()).commit("0,05", "compositionend");
      expect(document.execCommand).not.toHaveBeenCalled();
    });
  }
);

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
  ["12.5", 2, 3, ",", "12.5"],
  // A slip of the finger.
  ["1234", 1, 1, "x", "1,234"],
  ["1234", 3, 3, "-", "1,234"]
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
  ["5000", 0, 5, "1,234,567", "1,234,567"],
  // Copied out of the field while it was being typed: the next digit is a decimal.
  ["5000", 0, 5, "1,234.", "1,234."],
  ["5000", 0, 5, "1,234,567.", "1,234,567."],
  // The decimals are there already.
  ["5.25", 0, 1, "1,234.", "1,234.25"],
  ["5000", 0, 5, "0,05.", "0.05"]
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
