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
const remove = (length: number) => {
  for (let i = 0; i < length; i++) document.execCommand("delete");
};

/** Puts the text into a number field if the field takes all of it as a number, otherwise nothing. */
function insertReadable(input: HTMLInputElement, text: string): boolean {
  let taken = "";
  const listen = (e: Event) => {
    taken = (e as globalThis.InputEvent).data ?? "";
  };
  input.addEventListener("input", listen);
  insert(text);
  input.removeEventListener("input", listen);
  if (taken === text && !input.validity.badInput) return true;
  remove(taken.length);
  return false;
}

/**
 * A number field reads the decimal sign of the browser's own language, which no script can ask for:
 * one drops a comma, the next one takes "12." for a mistake. So the comma goes first, then the point.
 * Firefox reads a point in every language, but may take a comma for the thousands.
 */
function typeDecimalSign(input: HTMLInputElement) {
  const signs = navigator.userAgent.includes("Firefox/") ? ["."] : [",", "."];
  const isTaken = () => signs.some((sign) => insertReadable(input, sign));
  if (isTaken()) return;
  // On its own a sign is not a number yet.
  insert("0");
  if (!isTaken()) remove(1);
}

/** Whether the browser itself writes a comma in number fields. What was selected is gone then. */
function readsComma(input: HTMLInputElement): boolean {
  insert("0");
  const isRead = insertReadable(input, ",");
  remove(isRead ? 2 : 1);
  return isRead;
}

/**
 * For a field that takes an amount: a comma typed anywhere in it enters as its decimal sign, and a
 * pasted number is read on its own, not together with what is around it.
 */
export const decimalCommaInput = {
  onBeforeInput(e: InputEvent<HTMLInputElement>) {
    if (e.data !== ",") return;
    e.preventDefault();
    const input = e.currentTarget;
    if (input.type === "number") return typeDecimalSign(input);

    const { value, selectionStart, selectionEnd } = input;
    const rest = value.slice(0, selectionStart ?? 0) + value.slice(selectionEnd ?? 0);
    if (!rest.includes(".")) insert(".");
  },
  onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text").replace(/[^\d.,]/g, "");
    if (!text.includes(",")) return;
    e.preventDefault();

    const number = THOUSANDS_BY_POINT.test(text) ? text.replace(/\./g, "") : text;
    const input = e.currentTarget;
    if (input.type === "number" && readsComma(input)) {
      // A single one is no sign of the thousands there.
      insert(/^\d*,\d*$/.test(number) ? number : withDecimalPoint(number).replace(".", ","));
    } else {
      insert(withDecimalPoint(number));
    }
  }
};
