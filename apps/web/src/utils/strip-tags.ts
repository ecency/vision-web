/** Without its tags. The only "<" left has a space after it, so nested tags cannot join into a new one. */
export function stripTags(s: string) {
  return s
    .split("<")
    .map((part, i) => {
      if (!i) return part;
      return /^\s/.test(part) ? `<${part}` : part.slice(part.indexOf(">") + 1);
    })
    .join("");
}
