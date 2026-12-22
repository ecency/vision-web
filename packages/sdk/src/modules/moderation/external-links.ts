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
// Embedded images, removed before links are looked for. The classes stop at the
// next opener, so a body of unclosed ones stays linear.
const IMAGE_EMBED_RE = /!\[[^\[\]]*\]\([^()]*\)|<img\b[^<>]*>/gi;
// `[text](url)`: the reader sees the text, so the target is a link whatever it ends in.
const TEXT_LINK_RE = /\[\s*[^\[\]\s][^\[\]]*\]\(\s*<?((?:https?:)?\/\/[^\s)<>"'\]]+)/gi;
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
  const text = body.replace(IMAGE_EMBED_RE, " ");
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
  return false;
}
