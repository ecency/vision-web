/**
 * Outbound-link detection for the SEO/backlink-farm signal.
 *
 * A link only counts as outbound promotion when it leaves the Hive/Ecency
 * ecosystem and is not an embedded image, so ordinary on-platform references and
 * post illustrations never trip the check.
 */

// Hosts that are part of the Hive/Ecency ecosystem.
const INTERNAL_HOSTS = [
  "ecency.com",
  "ecency.app",
  "hive.blog",
  "hive.io",
  "hiveblocks.com",
  "peakd.com",
  "snapie.io",
  "hivesuite.app",
  "leofinance.io",
  "inleo.io",
  "3speak.tv",
  "d.buzz",
  "waivio.com"
];

// Image/media hosts: an embedded image is content, not a backlink.
const IMAGE_HOSTS = [
  "imgur.com",
  "images.hive.blog",
  "files.peakd.com",
  "i.ecency.com",
  "images.ecency.com",
  "steemitimages.com",
  "cdn.steemitimages.com",
  "media.giphy.com"
];

const IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|svg|bmp|avif)$/i;
// Embedded images, removed before links are looked for. Only what every renderer
// reads as an image: with an escaped "!", a blank line in the label, a space in
// the address or a malformed tag the reader gets a link instead. An escape is
// matched first, to be kept. Each repeat has one way to match, so a body of
// unclosed openers stays linear.
const IMAGE_EMBED_RE =
  /\\[\s\S]|!\[(?:[^\[\]\n]|\n(?![^\S\n]*\n)|\[(?:[^\[\]\n]|\[[^\[\]\n]*\])*\])*\]\(\s*(?:<(?:[^\s()<>]|\([^\s()<>]*\))+>|(?:[^\s()<>]|\([^\s()<>]*\))+)(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?\s*\)|<img(?:\s+[a-z][\w:.-]*(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'|[^\s"'=<>`]+))?)*\s*\/?>/gi;
// An address linked to itself, as Markdown or as `<a>`: shown like the bare
// address, so an image address is the image and not a link.
const SELF_LINK_RE =
  /\[((?:https?:)?\/\/[^\s()<>"'\[\]]+)\]\(\1\)|<a\s+href=(["'])((?:https?:)?\/\/[^\s<>"']+)\2\s*>\3<\/a>/g;
// `[text](url)`: the reader sees the text, so the target is a link whatever it
// ends in. Read from the label's end, as a label may hold brackets.
const TEXT_LINK_RE = /[^\s\[]\s*\]\(\s*<?((?:https?:)?\/\/[^\s)<>"'\]]+)/gi;
// The same for an `<a>` with text before anything but inline markup.
const TEXT_ANCHOR_RE = /<a\s[^<>]*>(?=(?:\s|<(?!\/?(?:a|img)\b)[^<>]*>)*[^\s<])/gi;
const HREF_RE = /\shref\s*=\s*["']?((?:https?:)?\/\/[^\s"'<>]+)/i;
// Match absolute AND protocol-relative URLs ("//host/..."), so the check can't be
// evaded with `[promo](//shop.example)` (the renderer allows protocol-relative hrefs).
const URL_RE = /(?:https?:)?\/\/[^\s)<>"'\]]+/gi;
// URLs in prose are commonly followed by punctuation ("https://ecency.com, and...");
// strip it so the host parses correctly and internal links do not false-positive.
// Cut by hand: an end-anchored `+` rescans every run of punctuation inside the URL.
const TRAILING_PUNCT = ".,;:!?'\"";

function withoutTrailingPunctuation(url: string): string {
  let end = url.length;
  while (end > 0 && TRAILING_PUNCT.includes(url[end - 1])) end--;
  return url.slice(0, end);
}

function hostOf(url: string): string {
  const m = /^(?:https?:)?\/\/([^/?#]+)/i.exec(url);
  return m ? m[1].toLowerCase().replace(/^www\./, "") : "";
}

function isOutbound(url: string): boolean {
  const host = hostOf(url);
  if (!host.includes(".")) {
    return false; // not a real domain (e.g. a stray "//something")
  }
  const matches = (h: string) => host === h || host.endsWith("." + h);
  if (INTERNAL_HOSTS.some(matches) || IMAGE_HOSTS.some(matches)) {
    return false; // Hive/Ecency or image host
  }
  return true;
}

function isExternalPromoLink(rawUrl: string): boolean {
  const url = withoutTrailingPunctuation(rawUrl);
  // A bare image address renders as the image. Only the path says so: an
  // extension in the query or the fragment can be put on any page's address.
  if (IMAGE_EXT_RE.test(url.split(/[?#]/, 1)[0])) {
    return false;
  }
  return isOutbound(url);
}

/** True if the post body contains an outbound (non-Hive, non-image) link. */
export function hasExternalLink(body: string | undefined | null): boolean {
  if (!body) {
    return false;
  }
  const text = body
    .replace(IMAGE_EMBED_RE, (match) => (match[0] === "\\" ? match : " "))
    .replace(SELF_LINK_RE, " $1$3 ");
  if (text.match(URL_RE)?.some(isExternalPromoLink)) {
    return true;
  }
  TEXT_LINK_RE.lastIndex = 0;
  let link: RegExpExecArray | null;
  while ((link = TEXT_LINK_RE.exec(text))) {
    if (isOutbound(withoutTrailingPunctuation(link[1]))) {
      return true;
    }
  }
  return (text.match(TEXT_ANCHOR_RE) ?? []).some((tag) => {
    const href = HREF_RE.exec(tag);
    return !!href && isOutbound(withoutTrailingPunctuation(href[1]));
  });
}
