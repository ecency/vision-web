import { simpleMarkdownToHTML } from "@ecency/render-helper";
import { withoutFencedCode } from "./dropped-markup";

/** A line that markdown hides, such as the map position: `[//]:# (!worldmappin ... d3scr)`. */
const HIDDEN_LINE =
  /^ {0,3}\[(?:\/\/|comment)\]:[ \t]*(?:#|<>)[ \t]+(?:\(.*\)|".*"|'.*')[ \t]*$/gim;

function hiddenLinesOf(body: string): string[] {
  const written = withoutFencedCode(body);
  const lines = (written.match(HIDDEN_LINE) ?? []).map((line) => line.trim());
  if (lines.length === 0) {
    return lines;
  }
  // An example in the code of a list or a quote looks the same, but readers see it.
  const doc = new DOMParser().parseFromString(simpleMarkdownToHTML(written), "text/html");
  let examples = Array.from(doc.querySelectorAll("pre"), (el) => el.textContent ?? "").join("\n");
  return lines.filter((line) => {
    const isExample = examples.includes(line);
    examples = examples.replace(line, () => "");
    return !isExample;
  });
}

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
