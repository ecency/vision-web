import { withoutCode } from "./dropped-markup";

/** A line that markdown hides, such as the map position: `[//]:# (!worldmappin ... d3scr)`. */
const HIDDEN_LINE = /^\[\/\/\]:# \(.*\)[ \t]*$/gm;

/**
 * The edited body with the hidden lines of the published one. The editor does not show them, so
 * the author can neither see nor keep them.
 */
export function withHiddenLinesOf(published: string, edited: string): string {
  const lines = (withoutCode(published).match(HIDDEN_LINE) ?? []).map((line) => line.trim());
  const missing = lines.filter((line) => !edited.includes(line));
  return missing.length ? `${edited}\n\n${missing.join("\n\n")}` : edited;
}
