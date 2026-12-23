/**
 * A typed amount with a point as its decimal sign. Many languages write "0,05": dropping that comma
 * made it 5. Commas next to a point, or more than one of them, only group the thousands.
 */
export function withDecimalPoint(typed: string): string {
  return !typed.includes(".") && typed.split(",").length === 2
    ? typed.replace(",", ".")
    : typed.replace(/,/g, "");
}
