// By `new RegExp`, as the compile target has no literals with this flag.
const DIRECTED = new RegExp("[\\p{L}\\u200E\\u200F\\u061C]", "u");
const RIGHT_TO_LEFT = new RegExp(
  "[\\u0590-\\u08FF\\u200F\\uFB1D-\\uFDFF\\uFE70-\\uFEFF\\u{10800}-\\u{10FFF}\\u{1E800}-\\u{1EFFF}]",
  "u"
);

/** Whether a text runs from right to left, by its first letter or mark, as `dir="auto"` decides it. */
export function isRightToLeft(text: string): boolean {
  return RIGHT_TO_LEFT.test(DIRECTED.exec(text)?.[0] ?? "");
}
