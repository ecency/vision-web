/** Without its tags. No "<" is left, so nested tags cannot join into a new one. */
export function stripTags(s: string) {
  return s
    .split("<")
    .map((part, i) => (i ? part.slice(part.indexOf(">") + 1) : part))
    .join("");
}
