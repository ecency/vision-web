import { simpleMarkdownToHTML } from "@ecency/render-helper";

const BLOCK = "p, li, h1, h2, h3, h4, h5, h6, pre, tr";

function rendered(body: string): Document {
  const doc = new DOMParser().parseFromString(simpleMarkdownToHTML(body), "text/html");
  // Two blocks side by side would read as one word.
  doc.querySelectorAll(`${BLOCK}, td, th, div, blockquote, br`).forEach((el) => {
    el.before(" ");
    el.after(" ");
  });
  return doc;
}

/** The pictures, links, players, tables and code of a body as they come out, however it writes them. */
function partsOf(doc: Document): string[] {
  return Array.from(doc.querySelectorAll("img[src], a[href], iframe[src], table, pre"), (el) => {
    if (el.tagName === "TABLE") {
      return `TABLE ${el.querySelectorAll("td, th").length}`;
    }
    if (el.tagName === "PRE") {
      return `PRE ${el.textContent?.replace(/\s+/g, " ").trim()}`;
    }
    const address = el.getAttribute("src") ?? el.getAttribute("href") ?? "";
    // An escape in a bare address becomes a part of it.
    const written = address.replace(/(?:%5C|\\)(?=[_*~])/gi, "");
    return `${el.tagName} ${written.replace(/^(https?:\/\/[^/]+)\/$/i, "$1")}`;
  });
}

const lengthOf = (doc: Document) =>
  (doc.body.textContent ?? "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim().length;

/** The text of each block, without the blocks in it: an item of a list can hold paragraphs. */
const paragraphsOf = (doc: Document) =>
  Array.from(doc.querySelectorAll(BLOCK), (block) => {
    const own = block.cloneNode(true) as Element;
    own.querySelectorAll(BLOCK).forEach((inner) => inner.remove());
    return own.textContent?.trim() ?? "";
  }).filter(Boolean);

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether every paragraph still has most of its words in the other text, joined or not. */
function hasWordsOf(before: Document, after: Document): boolean {
  // Each word of the other text stands for one of the original.
  const left = new Map<string, number>();
  for (const word of wordsOf(after.body.textContent ?? "")) {
    left.set(word, (left.get(word) ?? 0) + 1);
  }
  return paragraphsOf(before).every((paragraph) => {
    const words = wordsOf(paragraph);
    const found = words.filter((word) => {
      const count = left.get(word) ?? 0;
      left.set(word, count - 1);
      return count > 0;
    });
    return words.length === 0 || found.length > words.length / 2;
  });
}

/** Whether the text that was sent is the whole post, but for a few words. */
export function isWholePost(original: string, sent: string): boolean {
  return (
    sent.length >= original.trim().length * 0.95 && hasWordsOf(rendered(original), rendered(sent))
  );
}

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

  // A rewritten paragraph may have other words, so they are compared only when half are gone.
  if (paragraphsOf(after).length <= paragraphsOf(before).length / 2 && !hasWordsOf(before, after)) {
    return false;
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
