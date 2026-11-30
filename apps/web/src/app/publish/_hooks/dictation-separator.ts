/** The shape of a ProseMirror node this needs, kept structural so it is testable
 *  without constructing a real document. */
interface NodeBeforeLike {
  isText: boolean;
  text?: string | null;
  type: { name: string };
}

/**
 * Whether a dictated segment needs a leading space.
 *
 * Not `doc.textBetween(from - 1, from)`: that renders non-text leaves as an empty
 * string, so an inline image directly before the cursor looked identical to the start
 * of a block and the transcript was concatenated straight onto it.
 *
 * `nodeBefore` distinguishes the four cases that actually differ.
 */
export function dictationSeparator(nodeBefore: NodeBeforeLike | null | undefined): string {
  // Start of the block: nothing to separate from.
  if (!nodeBefore) {
    return "";
  }

  // Text: only if it does not already end in whitespace.
  if (nodeBefore.isText) {
    return /\s$/.test(nodeBefore.text ?? "") ? "" : " ";
  }

  // A line break already separates.
  if (nodeBefore.type.name === "hardBreak") {
    return "";
  }

  // Any other inline atom -- image, mention, emoji -- is content, and running text
  // straight onto it is exactly the bug this exists to prevent.
  return " ";
}

/**
 * The plain textarea counterpart, for the markdown comment box and the wave
 * composer: the text to insert at `caret` for a transcript. A leading space when
 * the character before the caret is not whitespace, a trailing one only before a
 * word (not punctuation), so the transcript never runs onto either neighbour.
 *
 * Regexes on slices with the `u` flag rather than `charAt`: charAt reads one UTF-16
 * code unit, so a letter outside the basic plane (two units) was not seen as one.
 */
export function dictationInsertion(value: string, caret: number, transcript: string): string {
  const leading = /\S$/u.test(value.slice(0, caret)) ? " " : "";
  const trailing = /^[\p{L}\p{N}]/u.test(value.slice(caret)) ? " " : "";
  return `${leading}${transcript}${trailing}`;
}

/** For a controlled composer: the next value, and where the caret goes (after the
 *  transcript, so consecutive segments append). */
export function spliceDictation(
  value: string,
  caret: number,
  transcript: string
): { value: string; caret: number } {
  const at = Math.min(Math.max(caret, 0), value.length);
  const insertion = dictationInsertion(value, at, transcript);
  return {
    value: `${value.slice(0, at)}${insertion}${value.slice(at)}`,
    caret: at + insertion.length
  };
}
