/**
 * `text.indexOf(token, from)` for positions that only grow: a token that is still
 * ahead is not looked up again, which keeps the scans below one pass over the text.
 */
function seeker(text: string, token: string | RegExp) {
  let found = -1;
  return (from: number) => {
    if (found < from) {
      if (typeof token === "string") {
        found = text.indexOf(token, from);
      } else {
        token.lastIndex = from;
        found = token.exec(text)?.index ?? -1;
      }
      if (found === -1) found = Infinity;
    }
    return found;
  };
}

const lineEndSeeker = (text: string) => seeker(text, /[\n\r\u2028\u2029]/g);

/** `text.replace(/!\[.*?\]\(.*?\)/g, "")`, without its cost on unclosed markup. */
function removeImages(text: string) {
  const nextUrl = seeker(text, "](");
  const nextClose = seeker(text, ")");
  const nextLine = lineEndSeeker(text);
  let result = "";
  let done = 0;

  for (let start = text.indexOf("!["); start !== -1; start = text.indexOf("![", start)) {
    const url = nextUrl(start + 2);
    const close = url === Infinity ? Infinity : nextClose(url + 2);
    if (close < nextLine(start)) {
      result += text.slice(done, start);
      start = done = close + 1;
    } else {
      start += 2;
    }
  }

  return result + text.slice(done);
}

/** `text.replace(/\[([^\]]*)\]\(.*?\)/g, "$1")`, without its cost on unclosed markup. */
function unwrapLinks(text: string) {
  const nextClose = seeker(text, ")");
  const nextLine = lineEndSeeker(text);
  let result = "";
  let done = 0;

  for (let start = text.indexOf("["); start !== -1; start = text.indexOf("[", start)) {
    const label = text.indexOf("]", start);
    if (label === -1) break;
    const close = text[label + 1] === "(" ? nextClose(label + 2) : Infinity;
    if (close < Infinity && close < nextLine(label + 2)) {
      result += text.slice(done, start) + text.slice(start + 1, label);
      start = done = close + 1;
    } else {
      // Every "[" before this "]" ends at the same "]".
      start = label + 1;
    }
  }

  return result + text.slice(done);
}

export function getPurePostText(text: string) {
  // Remove code blocks (```...``` and `...`)
  text = text.replace(/```[\s\S]*?```|`[^`]*`/g, "");

  // Remove images (![alt](url))
  text = removeImages(text);

  // Remove links ([text](url)), keep link text
  text = unwrapLinks(text);

  // Remove headers (#), lists (-, *, 1.), blockquotes (>), tables
  text = text
    .replace(/^[#*-]|^>\s/gm, "")
    .replace(/^[ \t]*\d+\.[ \t]/gm, "")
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
    // "I <3 Hive" and "x < 5" are no tags. Open signs in front of a tag go with it: each could make
    // a tag of the text behind it.
    text = text.replace(/<+(?:([a-z\/!?])[^>]*(?:>|$))?/gi, (match, tag) => (tag ? "" : match));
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
