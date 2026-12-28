import type { ClipboardEvent, InputEvent } from "react";

const THOUSANDS_BY_COMMA = /^[1-9]\d{0,2},\d{3}$/;
const THOUSANDS_BY_POINT = /^\d{1,3}(\.\d{3})+,\d+$/;

const signsOf = (text: string) => text.replace(/[^\d.,]/g, "");

// Thousands grouped by blanks or by the Swiss sign, not two cells of a table.
const NUMBERS = /[.,]?(?:[1-9]\d{0,2}(?:[ \u00a0\u2009\u202f'’]\d{3}(?!\d))+|\d+)[\d.,]*/g;

/**
 * The digits and signs of one number in a text, the first with a comma between them. What was
 * pasted may come with spaces, a currency sign, a unit or a second number: the point of "SWAP.HIVE"
 * is none of its signs, nor is the one that ends a sentence.
 */
function numberIn(text: string) {
  const numbers = text.match(NUMBERS) ?? [text];
  const number =
    numbers.find((one) => /,\d/.test(one)) ??
    numbers.find((one) => one.includes(",")) ??
    numbers[0];
  return signsOf(number).replace(/(,\d+)[.,]+$/, "$1");
}

/**
 * The text of an amount field with a point as its decimal sign. Many languages write "0,05":
 * dropping that comma made it 5. Commas that group the thousands go.
 *
 * `shown` is what the field held before, for a field that groups the thousands itself.
 */
export function withDecimalPoint(typed: string, shown = ""): string {
  if (typed === ".") return "0.";
  if (!typed.includes(",")) return typed;

  // A field that groups the thousands holds one number, maybe with a slip of the finger in it.
  const text = shown.includes(",") ? signsOf(typed) : numberIn(typed);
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

/**
 * Puts the text into a number field if the field takes all of it as a number, otherwise nothing.
 * Undefined if nothing was heard: the field left it out, or its events come after this handler, as
 * they do for a keyboard app.
 */
function insertReadable(input: HTMLInputElement, text: string): boolean | undefined {
  let taken: string | undefined;
  const listen = (e: Event) => {
    taken = (e as globalThis.InputEvent).data ?? "";
  };
  input.addEventListener("input", listen);
  insert(text);
  input.removeEventListener("input", listen);
  if (taken === undefined) return undefined;
  if (taken === text && !input.validity.badInput) return true;
  remove(taken.length);
  return false;
}

const isFirefox = () => navigator.userAgent.includes("Firefox/");

/**
 * A number field reads the decimal sign of the browser's own language, which no script can ask for:
 * one drops a comma, the next one takes "12." for a mistake. So the comma goes first, then the point.
 * Firefox reads a point in every language, but may take a comma for the thousands.
 */
function typeDecimalSign(input: HTMLInputElement) {
  const signs = isFirefox() ? ["."] : [",", "."];
  const isTaken = () => signs.some((sign) => insertReadable(input, sign));
  if (isTaken()) return;
  // On its own a sign is not a number yet.
  const isZeroRead = insertReadable(input, "0");
  if (isZeroRead === undefined) remove(1);
  if (!isZeroRead || isTaken()) return;
  const isWhole = /^-?\d+$/.test(input.value);
  remove(1);
  // Persian or Bengali: it is no number before the next digit.
  if (isWhole) insert(".");
}

const isCommaLanguage = () => (1.5).toLocaleString().includes(",");

/** Whether the browser itself writes a comma in number fields. What was selected is gone then. */
function readsComma(input: HTMLInputElement): boolean {
  const isZeroRead = insertReadable(input, "0");
  if (isZeroRead === undefined) remove(1);
  if (!isZeroRead) return !isFirefox() && isCommaLanguage();
  const isRead = !!insertReadable(input, ",");
  remove(isRead ? 2 : 1);
  return isRead;
}

/** What stays in the field when something takes the place of the selected text. */
const restOf = ({ value, selectionStart, selectionEnd }: HTMLInputElement) =>
  value.slice(0, selectionStart ?? 0) + value.slice(selectionEnd ?? 0);

/** Puts a whole number in, read on its own and not together with what is around it. */
function enterNumber(input: HTMLInputElement, typed: string, isGrouped: boolean) {
  // Dropped text comes before the focus does, and what is inserted goes to the focused field.
  input.focus();
  let number = numberIn(typed);
  if (THOUSANDS_BY_POINT.test(number)) number = number.replace(/\./g, "");
  const isComma = input.type === "number" && readsComma(input);
  // A single one is no sign of the thousands there.
  const isCommaDecimal = isComma || (!isGrouped && isCommaLanguage());
  const plain =
    isCommaDecimal && /^\d*,\d*$/.test(number)
      ? number.replace(",", ".")
      : withDecimalPoint(number);
  // Copied out of the field while it was typed, "1,234." goes on with its decimals.
  const isUnfinished =
    isGrouped && /^[1-9]\d{0,2}(,\d{3})+\.$/.test(typed.trim()) && !restOf(input).includes(".");
  insert(isComma ? plain.replace(".", ",") : plain + (isUnfinished ? "." : ""));
}

const commaInput = (isGrouped: boolean) => ({
  onBeforeInput(e: InputEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const isNumber = input.type === "number";
    // Several signs at once: dropped, or put in by a keyboard app. Not what an input method has
    // put in already, and a text field reads them in its `onChange`.
    const isWholeNumber =
      isNumber && e.data?.includes(",") && e.nativeEvent.type !== "compositionend";
    if (e.data !== "," && !isWholeNumber) return;
    e.preventDefault();
    if (e.data !== ",") return enterNumber(input, e.data, isGrouped);
    if (isNumber) return typeDecimalSign(input);

    if (!restOf(input).includes(".")) insert(".");
  },
  onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    if (!text.includes(",")) return;
    e.preventDefault();
    enterNumber(e.currentTarget, text, isGrouped);
  }
});

/** For a field that takes an amount: a comma typed anywhere in it enters as its decimal sign. */
export const decimalCommaInput = commaInput(false);
/** The same for one that groups the thousands by commas: what is copied out of it goes back in. */
export const groupedCommaInput = commaInput(true);
