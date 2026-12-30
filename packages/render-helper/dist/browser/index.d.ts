/**
 * Entry interface for Hive post data
 */
interface Entry {
    author?: string;
    permlink?: string;
    last_update?: string;
    body: any;
    json_metadata?: any;
}

interface RenderOptions {
    /** When true, video embeds (3Speak, YouTube, etc.) render as iframes directly without a play button overlay. */
    embedVideosDirectly?: boolean;
    /**
     * When true, auto-linkified `@user` and `#tag` chips render as inert `<span>`
     * instead of `<a>`. Only affects the non-app render path, which is the only
     * one that emits these chips. For consumers that have no profile or tag
     * routes to send a reader to (a single-author self-hosted blog), an `<a>`
     * pointing at `/@user` or `/trending/tag` is a dead link that is still
     * focusable, announced as a link, and crawlable. Classes are unchanged so
     * existing chip styling still applies.
     */
    inertAuthorAndTagChips?: boolean;
    /**
     * Absolute origin for links a consumer has no route to serve itself, e.g.
     * `https://ecency.com`. Only affects the non-app render path.
     *
     * This is for PROFILE SECTION links, `/@user/wallet`, `/@user/followers` and
     * the rest of SECTION_LIST. They are emitted as ordinary links, so a
     * consumer whose only matching route is `/:author/:permlink` routes them as a
     * post and tries to load one whose permlink is `wallet`. That is not a dead
     * route, so no route guard catches it, and it is not a chip, so
     * `inertAuthorAndTagChips` does not either.
     *
     * Post links themselves are deliberately NOT rewritten: `/@author/permlink`
     * is real content the consumer can resolve from the chain, and keeping it
     * internal is the point of a self-hosted blog.
     */
    externalProfileBase?: string;
    /**
     * When true, author-supplied pixel `width` and `height` on a body `<img>`
     * are kept. Browsers map that pair to an aspect ratio, so a consumer whose
     * images are `max-width: 100%; height: auto` reserves the box before the
     * file loads. The default strips both attributes, which is what every
     * current consumer renders, so opting in is a layout change: the author's
     * pixel size becomes the reserved box (still capped by `max-width`).
     *
     * Only a unitless pair inside a sane range is kept. Percentages, a single
     * side, and `style` are not: `style` stays blocked outright, because it is
     * the attribute an author would use to inject CSS.
     */
    preserveImageDimensions?: boolean;
    /**
     * Names this text among the others on its page, e.g. `author/permlink` of a
     * comment. It becomes a part of every id in the output and of the links
     * to them, so a footnote of one comment does not lead into the post or into
     * another comment. Without it the ids are as in every other text without it.
     */
    idScope?: string;
}

/**
 * SEO context for controlling rel attributes on external links in user-generated content.
 *
 * By default, all external links get rel="nofollow ugc noopener" to prevent link spam.
 * High-quality content (high author reputation + meaningful post rewards) earns followed links.
 */
interface SeoContext {
    /** Human-readable author reputation score (after accountReputation() conversion) */
    authorReputation?: number;
    /** Total post payout in USD */
    postPayout?: number;
}

declare function setSlowRenderThresholdMs(ms: number): void;
/**
 * @param obj - Entry object or raw markdown string
 * @param forApp - Whether rendering for app context
 * @param _webp - @deprecated Ignored. Format is now handled server-side via Accept header content negotiation.
 * @param parentDomain - Parent domain for iframe embed parameters
 * @param seoContext - Optional SEO context for structured data
 * @param renderOptions - Optional rendering options (e.g. embedVideosDirectly)
 */
declare function markdown2Html(obj: Entry | string, forApp?: boolean, _webp?: boolean, parentDomain?: string, seoContext?: SeoContext, renderOptions?: RenderOptions): string;

/**
 * The RAW (pre-proxify) URL of the image an entry's BODY renders first:
 * json_metadata.image, then the first body image. Deliberately NOT the same
 * order as catchPostImage, which reads json_metadata.thumbnails ahead of
 * image: a thumbnail is a card concern and the post body never renders it, so
 * a preload built from it would be wasted. Unlike catchPostImage it does NOT
 * proxify — callers need the original URL (e.g. to test picture-eligibility
 * for an LCP preload, since catchPostImage returns an already-proxified /p/
 * URL). Returns null when the fast path finds no unambiguous image (the caller
 * can fall back to catchPostImage).
 */
/**
 * The RAW (pre-proxify) URL of the image a CARD renders.
 *
 * Mirrors catchPostImage's precedence — `json_metadata.thumbnails` first, then
 * `json_metadata.image`, then the first body image — which is NOT the order
 * getEntryImageRawUrl uses: that one answers a body/LCP-preload question and
 * deliberately skips thumbnails. Use this when a caller has to reason about the
 * file the card will actually request (its extension, say), or it can end up
 * inspecting one asset while the card renders another.
 */
declare function getEntryCardImageRawUrl(obj: Entry | string): string | null;
/**
 * The image an entry page shows first, for its LCP preload (#2119): the
 * metadata cover, else the first body image or YouTube poster in source order,
 * flagged `poster` when it is a poster (the body renders that as a plain
 * format=match <img>, not a <picture>). Null when the regex scan cannot decide
 * (a markdown image it cannot read may come first). getEntryImageRawUrl keeps
 * ignoring posters: feed cards rank a regex-found image above an earlier one.
 */
declare function getEntryLcpImage(obj: Entry): {
    url: string;
    poster: boolean;
} | null;
declare function getEntryImageRawUrl(obj: Entry | string): string | null;
/**
 * The proxied image a feed card shows: catchPostImage(..., { fast: true })
 * without the markdown renderer, so a card bundle stays free of it (#2113).
 * Metadata (thumbnails, then image), the regex tiers and the video poster.
 */
declare function getEntryCardImage(obj: Entry | string, width?: number, height?: number, format?: string): string | null;

interface CatchPostImageOptions {
    /**
     * Stop after the metadata and regex tiers. The last tier is a full
     * markdown2Html + DOM parse, which on a long body with no image at all costs
     * hundreds of milliseconds of synchronous CPU; a feed of such rows can hold a
     * server's event loop for seconds. Callers that can live without the rare
     * markdown-only finds (video embed posters, for instance) set this and get
     * null back instead. Default false keeps every existing caller byte-identical.
     * A browser bundle that only needs this should import getEntryCardImage,
     * which leaves the markdown renderer out (#2113).
     */
    fast?: boolean;
}
declare function catchPostImage(obj: Entry | string, width?: number, height?: number, format?: string, options?: CatchPostImageOptions): string | null;

/**
 * Summary text of an entry or a raw body, without the markdown renderer.
 * `length` 0 means no truncation, as in getPostBodySummary.
 */
declare function getPostBodyText(obj: Entry | string, length?: number): string;

/**
 * Generate a text summary from an Entry object or raw string
 * @param obj - Entry object or raw post body string
 * @param length - Maximum length of the summary (default: 200, use 0 for no truncation)
 * @param platform - Target platform: 'web' for browser/Node.js, 'ios'/'android' for React Native (default: 'web')
 *                   Controls entity/placeholder handling - 'web' skips placeholder substitution, other values enable it
 * @returns Text summary of the post body
 */
declare function getPostBodySummary(obj: Entry | string, length?: number, platform?: 'ios' | 'android' | 'web'): string;

declare function setProxyBase(p: string): void;
declare function isLegacySizedProxyUrl(url?: string): boolean;
interface ProxifyOptions {
    /**
     * Request a tiny blurred LQIP placeholder. The proxy resizes to ~20px and
     * gaussian-blurs it (a few hundred bytes), for use behind the real image
     * while it loads.
     */
    blur?: boolean;
    /**
     * Route on-host uploads through the /p/ proxy even when no width/height is
     * requested, so the server still negotiates WebP/AVIF via the Accept header
     * (instead of streaming the original bytes from direct-serve). Use for
     * displayed `<img>` sources; leave off for OG/social images, where the
     * original format is safest.
     */
    forceProxy?: boolean;
}
/**
 * @param _format - @deprecated Ignored. The public API always requests 'match'
 * so the origin negotiates WebP/AVIF via the Accept header. Explicit per-format
 * renditions (for `<picture>`) are built via buildSrcSetForFormat /
 * buildPictureSources (webp pinned in the URL, avif Accept-negotiated).
 */
declare function proxifyImageSrc(url?: string, width?: number, height?: number, _format?: string, opts?: ProxifyOptions): string;
/**
 * Builds a srcset string with multiple width variants for responsive images.
 * Uses the image proxy's width parameter to serve appropriately sized images.
 * Format is locked to 'match' (Accept-negotiated) — see buildSrcSetForFormat
 * for explicit per-format renditions.
 */
declare function buildSrcSet(url?: string): string;
/**
 * Like buildSrcSet but pins an explicit output format in the URL (avif/webp/
 * match). Used for the webp `<source>` srcset of a `<picture>` (the avif one is
 * Accept-negotiated, see buildPictureSources): a format baked into the URL is
 * cache-safe behind a CDN that ignores the Accept header. Byte-identical to
 * buildSrcSet when format is 'match'.
 */
declare function buildSrcSetForFormat(url?: string, format?: 'avif' | 'webp' | 'match'): string;
/**
 * Whether a RAW (pre-proxify) image URL is safe to offer avif/webp `<source>`
 * renditions for. Requires an http(s) URL whose PATHNAME ends in a static-raster
 * extension and that is NOT already proxified — already-proxified routes (`/p/`
 * base58 hash, `/u/` avatars) have the original extension stripped, so we can't
 * prove the underlying bytes aren't an animated gif and must fall back to a bare
 * img. URL parsing (not string regex on the host) keeps the host comparison
 * exact and avoids an interpolated-hostname regex.
 */
declare function isPictureEligibleRawUrl(rawUrl?: string): boolean;
/**
 * Build the avif + webp `<source>` srcsets for a `<picture>` around a RAW image
 * URL, or null when the URL is ineligible (non-raster, animated, already
 * proxified, or a legacy host that bypasses the /p/ transform). Single
 * eligibility gate shared by the renderer so the decision can't diverge.
 */
declare function buildPictureSources(rawUrl?: string): {
    avif: string;
    webp: string;
} | null;

/**
 * The `sizes` value the renderer applies to in-body post images (see `img()`
 * and `createImageHTML()`). Exported as the single source of truth so consumers
 * preloading the LCP image (`<link rel="preload" as="image" imagesizes>`) can
 * match the exact srcset candidate the rendered <img> selects.
 */
declare const IMAGE_SIZES = "(max-width: 768px) 100vw, 700px";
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
declare function bodyImageSources(src: string): {
    src: string;
    srcSet: string;
    kept: boolean;
} | null;

declare function setCacheSize(size: number): void;

declare const SECTION_LIST: string[];

declare function isAllowedEmbedSrc(value?: string | null): boolean;

declare function isValidPermlink(permlink: string): boolean;

/**
 * Lightweight markdown-to-HTML conversion with sanitization.
 * Unlike the full `markdownToHTML`, this skips Hive-specific transforms
 * (image proxying, link internalizing, DOM traversal, etc.).
 *
 * Intended for editor input (TipTap), chat messages, and other contexts
 * where simple markdown rendering is sufficient.
 */
declare function simpleMarkdownToHTML(input: string): string;

/**
 * 3Speak video thumbnails (#2232). A video linked as a bare player address
 * (`https://play.3speak.tv/embed?v=<author>/<permlink>` on its own line) has no
 * image in the body, so the rendered `.markdown-video-link-speak` carries none.
 * The clients look for one: first in the post's `json_metadata.image`
 * (`pickThreeSpeakThumbnail`), then from 3Speak's watch API
 * (`getThreeSpeakWatchApiUrl`, `readThreeSpeakThumbnail`). render-helper only
 * holds the pure rules, so the web and the native port read them alike; the
 * request itself is the client's.
 */
/** `<author>/<permlink>` of a 3Speak player address (`data-embed-src`), or null for anything else. */
declare function getThreeSpeakVideoId(embedSrc: string): string | null;
/**
 * The thumbnail the post's `json_metadata.image` offers for the video at `embedSrc`: an image naming the video's
 * permlink, then one from a 3Speak CDN, then the first image. Absolute http(s) addresses only, trimmed; undefined
 * when there is none. `images` is whatever the author's client wrote, so anything that is not a list is ignored.
 */
declare function pickThreeSpeakThumbnail(images: unknown, embedSrc: string): string | undefined;
/**
 * 3Speak's watch API for `videoId` (`<author>/<permlink>`), in its info form: the full answer gives an embed video's
 * stored thumbnail as is (`ipfs://...` or a bare CID), the info answer an https address for every video.
 */
declare function getThreeSpeakWatchApiUrl(videoId: string): string;
/** The thumbnail of a watch API answer: an absolute https address (as the URL parser writes it), else null. */
declare function readThreeSpeakThumbnail(answer: unknown): string | null;

export { type Entry, IMAGE_SIZES, type ProxifyOptions, type RenderOptions, SECTION_LIST, type SeoContext, bodyImageSources, buildPictureSources, buildSrcSet, buildSrcSetForFormat, catchPostImage, getEntryCardImage, getEntryCardImageRawUrl, getEntryImageRawUrl, getEntryLcpImage, getPostBodyText, getThreeSpeakVideoId, getThreeSpeakWatchApiUrl, isAllowedEmbedSrc, isLegacySizedProxyUrl, isPictureEligibleRawUrl, isValidPermlink, pickThreeSpeakThumbnail, getPostBodySummary as postBodySummary, proxifyImageSrc, readThreeSpeakThumbnail, markdown2Html as renderPostBody, setCacheSize, setProxyBase, setSlowRenderThresholdMs, simpleMarkdownToHTML };
