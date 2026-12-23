import { simpleMarkdownToHTML } from "@ecency/render-helper";

/** The pictures, links and players of a body as they come out of it, however it writes them. */
function partsOf(body: string): string[] {
  const doc = new DOMParser().parseFromString(simpleMarkdownToHTML(body), "text/html");
  return Array.from(doc.querySelectorAll("img[src], a[href], iframe[src]"), (el) => {
    const address = el.getAttribute("src") ?? el.getAttribute("href") ?? "";
    // An escape in a bare address becomes a part of it.
    return `${el.tagName} ${address.replace(/(?:%5C|\\)(?=[_*~])/gi, "")}`;
  });
}

/** Whether a rewritten post still has every picture, link and video of the original. */
export function keepsPicturesAndLinks(original: string, rewritten: string): boolean {
  const kept = partsOf(rewritten);
  return partsOf(original).every((part) => {
    const at = kept.indexOf(part);
    if (at === -1) {
      return false;
    }
    kept.splice(at, 1);
    return true;
  });
}
