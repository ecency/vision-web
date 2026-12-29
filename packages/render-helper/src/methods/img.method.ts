import { proxifyImageSrc, buildSrcSet, getProxyBase, buildPictureSources } from "../proxify-image-src";
import { trimTrailingSlash, decodeDomImageSrc } from "../helper";
import { authorPixelSize } from "./image-dimensions";
import type { RenderOptions } from "../types";
import { isInternalThumbnail } from "./internal-thumbnail";
import { replaceInLongList } from "./replace-in-long-list";

/**
 * The `sizes` value the renderer applies to in-body post images (see `img()`
 * and `createImageHTML()`). Exported as the single source of truth so consumers
 * preloading the LCP image (`<link rel="preload" as="image" imagesizes>`) can
 * match the exact srcset candidate the rendered <img> selects.
 */
export const IMAGE_SIZES = "(max-width: 768px) 100vw, 700px";

/**
 * Wrap a displayed <img> (DOM path) in a <picture> with explicit avif/webp
 * <source>s, so the browser negotiates format client-side via distinct,
 * cache-safe URLs (the format lives in the URL, not the Accept header that the
 * CDN cache ignores). No-op when the raw URL is not picture-eligible, or when
 * the <img> is already inside a <picture> (traverse can re-enter the inner <img>
 * of a string-path <picture>). Web/self-hosted only — the caller gates on
 * `forApp === false` because React Native cannot render <picture>.
 */
function wrapInPicture(el: HTMLElement, rawUrl: string): void {
  const parent = el.parentNode;
  if (!parent) return;
  if (parent.nodeName && parent.nodeName.toLowerCase() === "picture") return;
  const sources = buildPictureSources(rawUrl);
  if (!sources) return;
  const doc = el.ownerDocument;
  if (!doc) return;
  const sizes = el.getAttribute("sizes") || IMAGE_SIZES;
  const picture = doc.createElement("picture");
  const avif = doc.createElement("source");
  avif.setAttribute("type", "image/avif");
  avif.setAttribute("srcset", sources.avif);
  avif.setAttribute("sizes", sizes);
  const webp = doc.createElement("source");
  webp.setAttribute("type", "image/webp");
  webp.setAttribute("srcset", sources.webp);
  webp.setAttribute("sizes", sizes);
  // avif first — the browser picks the first <source> it supports.
  replaceInLongList(el, picture);
  picture.appendChild(avif);
  picture.appendChild(webp);
  picture.appendChild(el);
}

export function img(el: HTMLElement, state?: { firstImageFound: boolean; imageCount?: number }, forApp = true, renderOptions?: RenderOptions): void {
  const src = el.getAttribute("src") || "";

  // Normalize encoded characters (shared with getEntryImageRawUrl so the LCP
  // preload's proxy hash byte-matches this rendered <img>/<picture>).
  const decodedSrc = decodeDomImageSrc(src);

  // Read before the strip. The default still removes width and height; the
  // option puts a validated pair back so the browser can reserve the box.
  const reserved = renderOptions?.preserveImageDimensions
    ? authorPixelSize(el.getAttribute("width"), el.getAttribute("height"))
    : null;

  // Sanitize dangerous attributes regardless of validity
  ["onerror", "dynsrc", "lowsrc", "width", "height"].forEach(attr => el.removeAttribute(attr));

  // ❌ Remove if javascript or empty/invalid
  const isInvalid = !src || decodedSrc.startsWith("javascript") || decodedSrc.startsWith("vbscript") || decodedSrc === "x";
  if (isInvalid) {
    el.removeAttribute("src");
    el.removeAttribute("srcset");
    el.removeAttribute("sizes");
    return;
  }

  // ❌ Skip relative paths (e.g., `photo.jpg`, `./photo.png`, `assets/pic.jpeg`)
  // Use trimmed decodedSrc for protocol check to handle leading/trailing whitespace
  const isRelative = !/^https?:\/\//i.test(decodedSrc) && !decodedSrc.startsWith("/");
  if (isRelative) {
    el.removeAttribute("src");
    el.removeAttribute("srcset");
    el.removeAttribute("sizes");
    return;
  }

  if (reserved) {
    el.setAttribute("width", reserved.width);
    el.setAttribute("height", reserved.height);
  }

  el.setAttribute("itemprop", "image");

  /*
    Tiered loading (#1672). Index 0 is the LCP candidate: eager + high, and the
    entry page separately preloads it. Index 1 is very likely inside or near
    the first viewport on multi-image posts; plain lazy put it at priority Low
    behind the script wave, so its blur-up placeholder sharpened seconds after
    the page looked settled. It loads eager at default priority, which keeps
    the high hint exclusive to the LCP image. Index 2 onward stays lazy: eager
    is not free (it fetches unconditionally, even for images never scrolled
    to), so the eager set is kept to the two images that plausibly pay off.
    imageCount falls back to firstImageFound so callers passing the old state
    shape keep the old first-image behavior.
  */
  // Avatars (mention bylines, tiny inline profile images) neither deserve an
  // eager slot nor should they consume one that a content image needs. Match
  // ONLY the proxy avatar route and the exact author-link class token: a
  // substring test on arbitrary URLs would misclassify legitimate content
  // like https://cdn.example/avatar/art.jpg, lazy-load a real LCP candidate
  // and hand the high hint to the wrong image.
  const avatarRoute = new RegExp(`^${trimTrailingSlash(getProxyBase()).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/u/[^/]+/avatar(?:/[a-z]+)?$`);
  const classTokens = (el.getAttribute("class") || "").split(/\s+/);
  const isAvatar = avatarRoute.test(decodedSrc) || classTokens.includes("er-author-link-image");
  // text() has told the picture of a further video to wait.
  const isSecondary = isAvatar || (isInternalThumbnail(el) && el.getAttribute("loading") === "lazy");
  if (isSecondary) {
    el.setAttribute("loading", "lazy");
    el.setAttribute("decoding", "async");
  }
  const imageIndex = !state || isSecondary ? 3 : (state.imageCount ?? (state.firstImageFound ? 1 : 0));
  if (state && !isSecondary) {
    state.imageCount = imageIndex + 1;
    state.firstImageFound = true;
  }
  if (isSecondary) {
    // attributes already set above; skip the tier
  } else if (imageIndex === 0) {
    el.setAttribute("loading", "eager");
    el.setAttribute("fetchpriority", "high");
  } else if (imageIndex === 1) {
    el.setAttribute("loading", "eager");
    el.setAttribute("decoding", "async");
  } else {
    el.setAttribute("loading", "lazy");
    el.setAttribute("decoding", "async");
  }
  // The high hint is EXCLUSIVE to index 0. Anything else that arrives with
  // one (author HTML passes the sanitizer; linkify grants a "first image"
  // high per text node) would compete with the real LCP request.
  if (isAvatar || imageIndex !== 0) {
    el.removeAttribute("fetchpriority");
  }

  // Only render-helper's own video thumbnails skip this step; an author's
  // class="no-replace" must not (#1999).
  const shouldReplace = !isInternalThumbnail(el);
  const base = trimTrailingSlash(getProxyBase());
  if (shouldReplace) {
    const sources = bodyImageSources(src)
    if (sources) {
      if (sources.src !== src) el.setAttribute("src", sources.src);
      if (sources.srcSet) {
        el.setAttribute("srcset", sources.srcSet);
        el.setAttribute("sizes", IMAGE_SIZES);
      }
      // Web/self-hosted: offer avif/webp via <picture>. The raw decodedSrc still
      // carries the original extension here (pre-proxify), which the eligibility
      // gate needs. The <img> above stays the format=match fallback.
      if (!forApp && !sources.kept) {
        wrapInPicture(el, decodedSrc);
      }
    } else if (/^https?:\/\//i.test(decodedSrc)) {
      // The proxy refuses this URL (too long or malformed). Loading it
      // straight from its host would expose readers to the author's server,
      // so drop it like an invalid src.
      el.removeAttribute("src");
      el.removeAttribute("srcset");
      el.removeAttribute("sizes");
    }
  }
  // An author's srcset can name any host, and the branches above leave it in
  // place next to an already proxied src. Keep it only when every candidate
  // is on the image proxy.
  const srcset = shouldReplace ? el.getAttribute("srcset") : null;
  if (srcset && srcset.split(",").some(c => !c.trim().startsWith(`${base}/`))) {
    el.removeAttribute("srcset");
    el.removeAttribute("sizes");
  }
}

/**
 * The src and srcset the body gives an image written as `src`, the one rule
 * for a markdown or HTML <img> (img) and a linkified URL or promoted link
 * (createImageHTML), and what the entry page preloads (#2191), or null when
 * the proxy refuses it.
 *
 * A src already on the proxy (/p/, /u/, a sized route) is kept as written; a
 * /p/ one gets the sized srcset of its hash. Any other goes through /p/,
 * unsized so uploads still get WebP/AVIF by Accept negotiation, with a srcset
 * of sized variants of the /p/ hash it got. A legacy host's /p/ route is
 * sized from that hash too: sized as written it only swaps the host back, so
 * every width would name the same unsized URL.
 */
export function bodyImageSources(src: string): { src: string; srcSet: string; kept: boolean } | null {
  const base = trimTrailingSlash(getProxyBase());
  // Kept trimmed: spaces around a src are not part of the URL.
  const written = src.trim();
  const kept = written.startsWith(`${base}/p/`)
    || written.startsWith(`${base}/u/`)
    || new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/\\d+x\\d+/`).test(written);
  if (kept) return { src: written, srcSet: written.startsWith(`${base}/p/`) ? buildSrcSet(written) : '', kept };
  const decoded = decodeDomImageSrc(src);
  // forceProxy: route the fallback src through /p/ even though no width is set,
  // so uploads still get WebP/AVIF via Accept negotiation instead of the
  // original-format direct-serve bytes. (srcset carries the resized variants.)
  const proxified = proxifyImageSrc(decoded, 0, 0, "match", { forceProxy: true });
  if (!proxified) return null;
  return { src: proxified, srcSet: buildSrcSet(proxified.startsWith(`${base}/p/`) ? proxified : decoded), kept };
}

// A value for a double-quoted attribute: a `"` (from a configured proxy base,
// say) is written as &quot; so it cannot end the attribute, and the `&` of a
// `&lt;` that is a part of the address so it is not read as a `<`.
const quoteAttr = (value: string): string => value.replace(/&(?=#?\w+;)/g, '&amp;').replace(/"/g, '&quot;');

export function createImageHTML(src: string, isLCP: boolean, forApp = true): string {
  // Decode with the same pipeline as the DOM path img() so the same source URL
  // hashes to the same proxy /p/ URL regardless of which render path produced it
  // (and so the LCP preload, which decodes via getEntryImageRawUrl, matches).
  const decoded = decodeDomImageSrc(src);
  const sources = bodyImageSources(src);
  if (!sources) return '';
  const proxified = sources.src;
  const srcset = sources.srcSet;
  const loading = isLCP ? 'eager' : 'lazy';
  const fetch = isLCP ? 'fetchpriority="high"' : 'decoding="async"';
  const srcsetAttr = srcset ? `srcset="${quoteAttr(srcset)}" sizes="${IMAGE_SIZES}"` : '';
  const imgTag = `<img
    class="markdown-img-link"
    src="${quoteAttr(proxified)}"
    ${srcsetAttr}
    loading="${loading}"
    ${fetch}
    itemprop="image"
  />`;

  // Web/self-hosted: wrap in <picture> with explicit avif/webp <source>s when
  // the source is picture-eligible. Self-closing <source/> — an explicit
  // </source> throws in the downstream xmldom re-parse. The <img> stays the
  // format=match fallback. App path (forApp) keeps the bare <img> (no <picture>
  // in React Native).
  if (!forApp) {
    const sources = buildPictureSources(decoded);
    if (sources) {
      return `<picture><source type="image/avif" srcset="${quoteAttr(sources.avif)}" sizes="${IMAGE_SIZES}" /><source type="image/webp" srcset="${quoteAttr(sources.webp)}" sizes="${IMAGE_SIZES}" />${imgTag}</picture>`;
    }
  }
  return imgTag;
}
