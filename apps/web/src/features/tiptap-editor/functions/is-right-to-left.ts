/** Whether a text runs from right to left, by its first letter, as `dir="auto"` decides it. */
export function isRightToLeft(text: string): boolean {
  const first = new RegExp("\\p{L}", "u").exec(text)?.[0] ?? "";
  return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(first);
}
