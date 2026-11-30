/**
 * One spacing rule for every composer (publish editor, markdown comment box, wave
 * and decks composers), on the plain text either side of the caret. Regexes carry
 * the `u` flag so a letter outside the basic plane is read as one code point.
 *
 * Leading space: unless the caret is at the start, after whitespace, or after
 * opening punctuation. Trailing space: unless the caret is at the end, before
 * whitespace, or before closing punctuation. An ASCII quote is ambiguous: it opens
 * at the start, after whitespace or opening punctuation (`say "|`, `("|`), or when a
 * word follows it (`foo.|"bar`); otherwise it closes (`"hi|"`).
 */
const OPENS = /[\s([{\u201C\u2018\u00AB]$/u;
const CLOSES = /^[\s.,;:!?\u2026)\]}\u201D\u2019\u00BB]/u;
const QUOTE_OPENS = /(^|[\s([{\u201C\u2018\u00AB])["']$/u;
const ASCII_QUOTE = /^["']/u;
const QUOTE_BEFORE_WORD = /^["'][\p{L}\p{N}]/u;
const ENDS_IN_WORD = /\S$/u;

function leadingSpace(before: string): string {
  return before === "" || OPENS.test(before) || QUOTE_OPENS.test(before) ? "" : " ";
}

function trailingSpace(before: string, after: string): string {
  if (after === "" || CLOSES.test(after)) {
    return "";
  }
  if (ASCII_QUOTE.test(after) && !QUOTE_BEFORE_WORD.test(after) && ENDS_IN_WORD.test(before)) {
    return "";
  }
  return " ";
}

/**
 * The text to insert for a transcript, given the plain text before and after the
 * caret. The transcript is trimmed: whitespace it carries (" Hello.\n") would
 * double the spacing above.
 */
export function dictationInsertionBetween(before: string, after: string, transcript: string): string {
  return `${leadingSpace(before)}${transcript.trim()}${trailingSpace(before, after)}`;
}

/** For a plain textarea (markdown comment box, wave composers). */
export function dictationInsertion(value: string, caret: number, transcript: string): string {
  return dictationInsertionBetween(value.slice(0, caret), value.slice(caret), transcript);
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
