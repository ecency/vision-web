/**
 * One spacing rule for every composer (publish editor, markdown comment box, wave
 * and decks composers), on the plain text either side of the caret. Regexes carry
 * the `u` flag so a letter outside the basic plane is read as one code point.
 *
 * Leading space: unless the caret is at the start, after whitespace, or after
 * opening punctuation. Trailing space: unless the caret is at the end, before
 * whitespace, or before closing punctuation. An ASCII quote is ambiguous, so it is
 * read once from its own neighbours, the same whichever side the caret is on: it
 * opens at the start or after whitespace or opening punctuation (`say "`, `("`);
 * after a word it closes or is an apostrophe (`"hi"`, `Jane's`). Between punctuation
 * and a word it opens (`foo."bar`), unless it matches an earlier quote on the line
 * (`"Stop!"now`).
 */
const OPENS = /[\s([{\u201C\u2018\u00AB]$/u;
const CLOSES = /^[\s.,;:!?\u2026)\]}\u201D\u2019\u00BB]/u;
const OPEN_CONTEXT = /^[\s([{\u201C\u2018\u00AB]$/u;
// \p{M}: an accent typed as its own combining mark belongs to the letter before it.
const WORD = /^[\p{L}\p{M}\p{N}]$/u;
const QUOTE_AT_END = /["']$/u;
const QUOTE_AT_START = /^["'](.?)/su;
const FIRST = /^./su;
const LAST = /.$/su;

const isWord = (ch: string | undefined) => ch !== undefined && WORD.test(ch);

/** Quotes of this kind on the current line, leaving out apostrophes inside words. */
function quotesOnLine(text: string, quote: string): number {
  const chars = Array.from(text.slice(text.lastIndexOf("\n") + 1));
  return chars.filter((ch, i) => ch === quote && !(isWord(chars[i - 1]) && isWord(chars[i + 1])))
    .length;
}

/** Whether a quote opens, from the text before it and the character after it. */
function quoteOpens(earlier: string, quote: string, next: string): boolean {
  const prev = LAST.exec(earlier)?.[0] ?? "";
  if (prev === "" || OPEN_CONTEXT.test(prev)) {
    return true;
  }
  if (isWord(prev) || !isWord(next)) {
    return false;
  }
  return quotesOnLine(earlier, quote) % 2 === 0;
}

function leadingSpace(before: string, after: string): string {
  if (before === "" || OPENS.test(before)) {
    return "";
  }
  if (QUOTE_AT_END.test(before)) {
    const quote = before.slice(-1);
    if (quoteOpens(before.slice(0, -1), quote, FIRST.exec(after)?.[0] ?? "")) {
      return "";
    }
  }
  return " ";
}

function trailingSpace(before: string, after: string): string {
  if (after === "" || CLOSES.test(after)) {
    return "";
  }
  const quote = QUOTE_AT_START.exec(after);
  if (quote && !quoteOpens(before, after[0], quote[1])) {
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
  return `${leadingSpace(before, after)}${transcript.trim()}${trailingSpace(before, after)}`;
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
