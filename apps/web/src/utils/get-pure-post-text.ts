import { regexMatches } from "./regex-matches";

/**
 * Replace every `<opening><url>)` whose URL closes on its own line. One pass: the
 * next ")" and line end are looked up once and reused, however many openings
 * share them.
 */
function replaceLinks(text: string, opening: RegExp, replacement: (label: string) => string) {
  let result = "";
  let done = 0;
  let lineEnd = -1;
  let close = -1;

  for (const match of regexMatches(text, opening)) {
    if (match.index < done) continue; // inside a URL that was already replaced
    const url = match.index + match[0].length;
    if (lineEnd < url) {
      const next = text.indexOf("\n", url);
      lineEnd = next === -1 ? text.length : next;
    }
    if (close < url) {
      const next = text.indexOf(")", url);
      close = next === -1 ? Infinity : next;
    }
    if (close < lineEnd) {
      result += text.slice(done, match.index) + replacement(match[1]);
      done = close + 1;
    }
  }

  return result + text.slice(done);
}

export function getPurePostText(text: string) {
  // Remove code blocks (```...``` and `...`)
  text = text.replace(/```[\s\S]*?```|`[^`]*`/g, "");

  // Remove images (![alt](url)); the alt text may hold one level of brackets
  text = replaceLinks(text, /!\[((?:\\.|[^\[\]\\\n]|\[[^\[\]\n]*\])*)\]\(/g, () => "");

  // Remove links ([text](url)), keep link text
  text = replaceLinks(text, /\[([^\[\]]*)\]\(/g, (label) => label);

  // Remove headers (#), lists (-, *, 1.), blockquotes (>), tables
  text = text
    .replace(/^[#*-]|^>\s/gm, "")
    .replace(/\d+(\.\s)?/g, (number, dot) => (dot ? "" : number))
    .replace(/\|.*?\|/g, "");

  // Remove inline Markdown formatting (**bold**, *italic*, _italic_)
  text = text.replace(/(\*\*|__|\*|_)(.*?)\1/g, "$2");

  // Remove HTML tags & comments. Patterns intentionally match unclosed
  // forms via `(?:>|$)` / `(?:-->|$)` so an input ending mid-tag like
  // `…<script` or `…<!--abc` is fully stripped in a single pass (without
  // this, CodeQL's incomplete-multi-character-sanitization rule fires
  // because the regex is judged locally and doesn't see downstream
  // cleanup). Loop until idempotent to also catch nested payloads like
  // `<scr<script>ipt>`.
  let prev: string;
  do {
    prev = text;
    text = text.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
    text = text.replace(/<[^>]*(?:>|$)/g, "");
  } while (text !== prev);

  // Remove URLs (http:// or https://)
  text = text.replace(/https?:\/\/[^\s/$.?#].[^\s]*/g, "");

  return text;
}

/**
 * Version for word counting that tokenizes CJK characters as individual words.
 */
export function getPurePostTextForWordCount(text: string) {
  text = getPurePostText(text);
  // Treat each CJK character as a separate word for counting
  text = text.replace(/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/g, " $& ");
  return text;
}

/**
 * Word count of a post body, as shown in the entry stats bar.
 */
export function countPostWords(body: string): number {
  return getPurePostTextForWordCount(body)
    .trim()
    .split(/\s+/)
    .filter((word) => word).length;
}
