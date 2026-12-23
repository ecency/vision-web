import { simpleMarkdownToHTML } from "@ecency/render-helper";

const rendered = (body: string) =>
  new DOMParser().parseFromString(simpleMarkdownToHTML(body), "text/html");

/** The pictures, links, players, tables and code of a body as they come out, however it writes them. */
function partsOf(doc: Document): string[] {
  return Array.from(doc.querySelectorAll("img[src], a[href], iframe[src], table, pre"), (el) => {
    const address = el.getAttribute("src") ?? el.getAttribute("href") ?? "";
    // An escape in a bare address becomes a part of it.
    const written = address.replace(/(?:%5C|\\)(?=[_*~])/gi, "");
    return `${el.tagName} ${written.replace(/\/$/, "")}`;
  });
}

const lengthOf = (doc: Document) =>
  (doc.body.textContent ?? "").replace(/https?:\/\/\S+/g, "").trim().length;

const paragraphsOf = (doc: Document) =>
  Array.from(
    doc.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, pre, tr"),
    (el) => el.textContent?.trim() ?? ""
  ).filter(Boolean);

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Whether a rewritten post still has every picture, link and video of the original, and enough of
 * its text. Paragraphs may be joined as long as their words are still there.
 */
export function keepsPartsOf(original: string, rewritten: string): boolean {
  const before = rendered(original);
  const after = rendered(rewritten);
  if (lengthOf(after) < lengthOf(before) / 2) {
    return false;
  }

  const paragraphs = paragraphsOf(before);
  if (paragraphsOf(after).length < paragraphs.length / 2) {
    // Each word of the answer stands for one of the original.
    const left = new Map<string, number>();
    for (const word of wordsOf(after.body.textContent ?? "")) {
      left.set(word, (left.get(word) ?? 0) + 1);
    }
    const isGone = (paragraph: string) => {
      const words = wordsOf(paragraph);
      const found = words.filter((word) => {
        const count = left.get(word) ?? 0;
        left.set(word, count - 1);
        return count > 0;
      });
      return words.length > 0 && found.length <= words.length / 2;
    };
    if (paragraphs.some(isGone)) {
      return false;
    }
  }

  const kept = partsOf(after);
  return partsOf(before).every((part) => {
    // An address may become a secure one.
    const at = kept.findIndex((k) => k === part || k === part.replace(" http://", " https://"));
    if (at === -1) {
      return false;
    }
    kept.splice(at, 1);
    return true;
  });
}
