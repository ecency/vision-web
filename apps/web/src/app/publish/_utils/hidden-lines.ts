import { withoutFencedCode } from "./dropped-markup";

/** A line that markdown hides, such as the map position: `[//]:# (!worldmappin ... d3scr)`. */
const HIDDEN_LINE =
  /^ {0,3}\[(?:\/\/|comment)\]:[ \t]*(?:#|<>)[ \t]+(?:\(.*\)|".*"|'.*')[ \t]*$/gim;

const hiddenLinesOf = (body: string) =>
  (withoutFencedCode(body).match(HIDDEN_LINE) ?? []).map((line) => line.trim());

export const hasHiddenLines = (body: string | undefined) =>
  !!body && hiddenLinesOf(body).length > 0;

/**
 * The edited body with the hidden lines of the published one. The editor does not show them, so
 * the author can neither see nor keep them.
 */
export function withHiddenLinesOf(published: string, edited: string): string {
  const kept = hiddenLinesOf(edited);
  const missing = hiddenLinesOf(published).filter((line) => !kept.includes(line));
  return missing.length ? `${edited}\n\n${missing.join("\n\n")}` : edited;
}
