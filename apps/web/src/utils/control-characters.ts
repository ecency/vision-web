/** Text without the control characters that do not belong in a post. Tabs and line breaks do. */
export const withoutControlCharacters = (text: string) =>
  text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, "");
