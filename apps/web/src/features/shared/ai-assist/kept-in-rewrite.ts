const ADDRESS = /https?:\/\/[^\s<>"'`\]]+/g;

/** Up to the bracket that closes the link around it: `page(one)` keeps its own pair. */
function withinItsLink(text: string): string {
  let open = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") {
      open++;
    } else if (text[i] === ")" && --open < 0) {
      return text.slice(0, i);
    }
  }
  return text;
}

/** Addresses of a body, however it escapes them: `a\\_b` and `a_b`, `&amp;` and `&`. */
function addressesOf(body: string): string[] {
  const text = body.replace(/\\(?=[^A-Za-z0-9\s])/g, "").replace(/&amp;/g, "&")
    // A link that shows its own address is one address.
    .replace(/\[(https?:\/\/[^\]\s]+)\]\(\1\)/g, "$1");
  const found: string[] = [];
  ADDRESS.lastIndex = 0;
  for (let match; (match = ADDRESS.exec(text)); ) {
    const address = withinItsLink(match[0]);
    ADDRESS.lastIndex = match.index + address.length;
    found.push(address.replace(/[.,;:!?*]+$/, ""));
  }
  return found;
}

const PICTURE = /!\[[^\]]*\]\(|<img\s[^>]*>/gi;

const picturesOf = (body: string) => body.match(PICTURE)?.length ?? 0;

/** Whether a rewritten post still has every picture, link and video of the original. */
export function keepsPicturesAndLinks(original: string, rewritten: string): boolean {
  if (picturesOf(rewritten) < picturesOf(original)) {
    return false;
  }
  const kept = addressesOf(rewritten);
  return addressesOf(original).every((address) => {
    const at = kept.indexOf(address);
    if (at === -1) {
      return false;
    }
    kept.splice(at, 1);
    return true;
  });
}
