import { simpleMarkdownToHTML } from "@ecency/render-helper";

// Closed by a line of the same marks, at least as many, or by the end of the text.
const FENCED_CODE =
  /^ {0,3}(?:(`{3,})[^`\n]*\n[\s\S]*?(?:^ {0,3}\1`*[ \t]*$|$(?![\s\S]))|(~{3,})(?!~)[^\n]*\n[\s\S]*?(?:^ {0,3}\2~*[ \t]*$|$(?![\s\S])))/gm;
// A limit on the run: a long line of backticks would be read again from each of them.
const INLINE_CODE = /(`{1,10})[^`\n]+\1/g;

export const withoutFencedCode = (body: string) => body.replace(FENCED_CODE, "");
const withoutCode = (body: string) => withoutFencedCode(body).replace(INLINE_CODE, "");

/** Tags without a counterpart in the editor: it leaves them out, or keeps only their text. */
const DROPPED_TAG = /<(?:iframe|video|audio|sub|sup|u|ins|details)[\s>]/i;
/** The text of a footnote: the editor turns it into a list at the end. */
const FOOTNOTE = /^ {0,3}\[\^[^\]\n]+\]:/m;
const LAYOUT_CLASS =
  /class\s*=\s*["'][^"']*(?:pull-left|pull-right|text-justify|text-right|text-center)/i;

/**
 * Whether the editor would lose a part of this body that readers see, so the author has to know before
 * a change is stored.
 */
export function hasMarkupTheEditorDrops(body: string | undefined): boolean {
  if (!body) {
    return false;
  }
  const written = withoutCode(body);
  if (DROPPED_TAG.test(written) || FOOTNOTE.test(written)) {
    return true;
  }
  if (!LAYOUT_CLASS.test(written)) {
    return false;
  }
  const doc = new DOMParser().parseFromString(simpleMarkdownToHTML(body), "text/html");
  // A picture on one side is kept, a column of text is not.
  return Array.from(
    doc.querySelectorAll(".pull-left, .pull-right, .text-justify, .text-right, .text-center")
  ).some((el) => !!el.textContent?.trim());
}
