import type { ClipboardEvent, InputEvent } from "react";

const THOUSANDS_BY_COMMA = /^[1-9]\d{0,2},\d{3}$/;
const THOUSANDS_BY_POINT = /^\d{1,3}(\.\d{3})+,\d+$/;

/**
 * The text of an amount field with a point as its decimal sign. Many languages write "0,05":
 * dropping that comma made it 5. Commas that group the thousands go.
 *
 * `shown` is what the field held before, for a field that groups the thousands itself.
 */
export function withDecimalPoint(typed: string, shown = ""): string {
  if (typed === ".") return "0.";
  if (!typed.includes(",")) return typed;

  // What was pasted may come with spaces, a unit or a currency sign.
  const text = typed.replace(/[^\d.,]/g, "");
  const isJustTyped = text.endsWith(",") && text.length > shown.length;
  const isGrouping =
    text.split(",").length !== 2 || THOUSANDS_BY_COMMA.test(text) || shown.includes(",");

  const comma = text.lastIndexOf(",");
  const isDecimal = !text.includes(".") && (isJustTyped || !isGrouping);
  const amount = isDecimal ? `${text.slice(0, comma)}.${text.slice(comma + 1)}` : text;
  const plain = amount.replace(/,/g, "");
  return plain === "." ? "0." : plain;
}

const insert = (text: string) => document.execCommand("insertText", false, text);

/**
 * For a field that takes an amount: a comma typed anywhere in it enters as a point, and a pasted
 * number is read on its own, not together with what is around it. A number field needs this as
 * well: a browser whose own language writes a point drops the comma there.
 */
export const decimalCommaInput = {
  onBeforeInput(e: InputEvent<HTMLInputElement>) {
    if (e.data !== ",") return;
    e.preventDefault();
    insert(".");
  },
  onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text").replace(/[^\d.,]/g, "");
    if (!text.includes(",")) return;
    e.preventDefault();
    insert(withDecimalPoint(THOUSANDS_BY_POINT.test(text) ? text.replace(/\./g, "") : text));
  }
};
