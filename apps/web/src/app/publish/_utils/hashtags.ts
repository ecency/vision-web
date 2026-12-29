import { simpleMarkdownToHTML } from "@ecency/render-helper";
import { regexMatches } from "@/utils/regex-matches";

/** The hashtags a reader sees in a post: not the end of an address, not a sign in code or a colour. */
export function hashtagsIn(body: string): string[] {
  const doc = new DOMParser().parseFromString(simpleMarkdownToHTML(body), "text/html");
  doc.querySelectorAll("a, code, pre, style, script").forEach((el) => el.remove());

  // Built through `new RegExp`: a unicode-flagged regex literal is not allowed by this
  // project's ES5 compilation target.
  const hashtags = new RegExp("(?:^|[^A-Za-z0-9_/&#])(#[\\p{L}\\p{N}\\p{M}_-]+(?:/?#[\\p{L}\\p{N}\\p{M}_-]+)*)", "gu");
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const found: string[] = [];
  while (walker.nextNode()) {
    regexMatches((walker.currentNode as Text).data, hashtags).forEach(([, chain]) =>
      found.push(...chain.split(/\/?#/).filter(Boolean))
    );
  }
  return Array.from(new Set(found));
}
