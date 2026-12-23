import { simpleMarkdownToHTML } from "@ecency/render-helper";

/** A line that markdown hides, such as the map position: `[//]:# (!worldmappin ... d3scr)`. */
const HIDDEN_LINE =
  /^ {0,3}\[(?:\/\/|comment)\]:[ \t]*(?:#|<>)[ \t]+(?:\(.*\)|".*"|'.*')[ \t]*$/gim;

function hiddenLinesOf(body: string): string[] {
  const lines = (body.match(HIDDEN_LINE) ?? []).map((line) => line.trim());
  if (lines.length === 0) {
    return lines;
  }
  // An example in a block of code or HTML looks the same, but readers see it.
  const doc = new DOMParser().parseFromString(simpleMarkdownToHTML(body), "text/html");
  doc.querySelectorAll(":not(pre) > code").forEach((el) => el.remove());
  let shown = doc.body.textContent ?? "";
  return lines.filter((line) => {
    const isShown = shown.includes(line);
    shown = shown.replace(line, () => "");
    return !isShown;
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
