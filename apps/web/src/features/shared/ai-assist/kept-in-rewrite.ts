import { simpleMarkdownToHTML } from "@ecency/render-helper";

const rendered = (body: string) =>
  new DOMParser().parseFromString(simpleMarkdownToHTML(body), "text/html");

/** The pictures, links and players of a body as they come out of it, however it writes them. */
function partsOf(doc: Document): string[] {
  return Array.from(doc.querySelectorAll("img[src], a[href], iframe[src]"), (el) => {
    const address = el.getAttribute("src") ?? el.getAttribute("href") ?? "";
    // An escape in a bare address becomes a part of it.
    return `${el.tagName} ${address.replace(/(?:%5C|\\)(?=[_*~])/gi, "")}`;
  });
}

const lengthOf = (doc: Document) =>
  (doc.body.textContent ?? "").replace(/https?:\/\/\S+/g, "").trim().length;

const paragraphsOf = (doc: Document) =>
  Array.from(doc.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, pre, tr")).filter((el) =>
    el.textContent?.trim()
  ).length;

/**
 * Whether a rewritten post still has every picture, link and video of the original, and enough of
 * its text. Paragraphs may be joined as long as their words are still there.
 */
export function keepsPartsOf(original: string, rewritten: string): boolean {
  const before = rendered(original);
  const after = rendered(rewritten);
  const share = lengthOf(after) / Math.max(lengthOf(before), 1);
  const losesParagraphs = paragraphsOf(after) < paragraphsOf(before) / 2;
  if (lengthOf(before) > 0 && (share < 0.5 || (share < 0.95 && losesParagraphs))) {
    return false;
  }
  const kept = partsOf(after);
  return partsOf(before).every((part) => {
    const at = kept.indexOf(part);
    if (at === -1) {
      return false;
    }
    kept.splice(at, 1);
    return true;
  });
}
