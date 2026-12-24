/** Text without the control characters that do not belong in a post. Tabs and line breaks do. */
export const withoutControlCharacters = (text: string) =>
  text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, "");

/** The same for a wave or a deck thread, where a tab that starts a line would make a code block of it. */
export const cleanShortText = (text: string) =>
  withoutControlCharacters(text).replace(/^[ \t]+/gm, (blanks) => blanks.replace(/\t/g, ""));
