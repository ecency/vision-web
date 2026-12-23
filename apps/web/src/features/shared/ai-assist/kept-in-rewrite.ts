const ADDRESS = /https?:\/\/[^\s<>"')\]]+/g;

/** Addresses of a body, however it escapes them: `a\\_b` and `a_b`, `&amp;` and `&`. */
function addressesOf(body: string): string[] {
  return (
    body
      .replace(/\\(?=[^A-Za-z0-9\s])/g, "")
      .replace(/&amp;/g, "&")
      .match(ADDRESS) ?? []
  );
}

/** Whether a rewritten post still has every picture, link and video of the original. */
export function keepsPicturesAndLinks(original: string, rewritten: string): boolean {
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
