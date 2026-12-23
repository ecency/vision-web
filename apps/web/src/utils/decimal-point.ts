/**
 * A typed amount with a point as its decimal sign. Many languages write "0,05": dropping that comma
 * made it 5. Commas that group the thousands go.
 *
 * `shown` is what the field held before, for a field that groups the thousands itself.
 */
export function withDecimalPoint(typed: string, shown = ""): string {
  const isJustTyped = typed.endsWith(",") && typed.length > shown.length;
  const isGrouping =
    typed.includes(".") ||
    typed.split(",").length !== 2 ||
    /^[1-9]\d{0,2},\d{3}$/.test(typed) ||
    shown.includes(",");

  const amount =
    (isJustTyped && !typed.includes(".")) || !isGrouping
      ? `${typed.slice(0, typed.lastIndexOf(","))}.${typed.slice(typed.lastIndexOf(",") + 1)}`
      : typed;
  const plain = amount.replace(/,/g, "");
  return plain === "." ? "0." : plain;
}
