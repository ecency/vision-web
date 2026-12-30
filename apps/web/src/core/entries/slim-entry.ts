import { getEntryCardImage, getEntryImageRawUrl, proxifyImageSrc } from "@ecency/render-helper";
import { hasExternalLink } from "@ecency/sdk";
import { Entry } from "@/entities";
import { parseEntryLocationFromBody } from "./entry-location";
import { annotateLanguageHints } from "./language-hint";
import { ENTRY_SUMMARY_LENGTH, entrySummary } from "./entry-summary";

/**
 * Feed cards render a ~200 character summary and a thumbnail, but the bridge
 * feeds (`get_ranked_posts` / `get_account_posts`) hand back every post's full
 * markdown body. On an anonymous `/trending` load those bodies measured 211 KB of
 * a 350 KB RSC payload, and they cost again on the client: every page fetched
 * while scrolling parks another 20 bodies in the query cache.
 *
 * `slimEntry` runs where the body is still in hand — inside the feed queryFn, so
 * SSR and client fetches produce identical entries — derives everything a card
 * needs into `json_metadata`, then blanks the body. Cards, the LCP thumbnail
 * preload and the location chip keep working unchanged, and because both sides
 * of hydration see the same object there is no text/src mismatch.
 *
 * Not for comment/reply lists: their cards have no title or metadata to fall back
 * on, so the body IS their content. Callers pick, via `slimEntries`' call sites.
 */

/** Same length the card passes to postBodySummary, so the text is unchanged. */
export const SLIM_SUMMARY_LENGTH = ENTRY_SUMMARY_LENGTH;

/**
 * The first usable URL in an author-written metadata field.
 *
 * Neither `image` nor `thumbnails` can be trusted to hold the type it is declared
 * with: json_metadata is whatever the publishing client wrote. `image` really does
 * arrive as a bare string, which is why catchPostImage handles both, and a
 * `thumbnails` that is not an array used to throw straight out of the queryFn,
 * failing the whole page rather than one card.
 */
function firstUrl(value: unknown): string | undefined {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.find((url): url is string => typeof url === "string" && url.length > 0);
  }
  return undefined;
}

function pickThumbnail(entry: Entry): string | undefined {
  const meta = entry.json_metadata;

  // Order requested for cards: an explicit thumbnail wins over the cover image,
  // since `thumbnails` is published for exactly this purpose (3Speak, Liketu).
  //
  // Worth knowing if this order is ever extended: render-helper memoizes
  // catchPostImage per author/permlink/update AND size, process-wide, so a card
  // (600x500) and the entry page's LCP preload (same size) share one cache slot.
  // They agree today because every sampled post that carries both fields sets
  // them to the same URL (70 of 70, out of 461 live rows across trending, hot,
  // created, promoted, tags and communities), so the value cached from a feed row
  // is the value the post page would have computed. A publisher that set them to DIFFERENT urls would hand
  // the post page a preload that its body does not render, and the LCP image
  // would download twice.
  // One that is no picture (`not a url`, a path) is passed over, as the card
  // does on the full entry: the body it would go on to is not there any more.
  const thumbnail = [firstUrl(meta?.thumbnails), firstUrl(meta?.image)].find((url) =>
    proxifyImageSrc(url)
  );
  if (thumbnail) {
    return thumbnail;
  }

  // Nothing in metadata: recover what catchPostImage would have found on the full
  // entry, while the body is still here to look at.
  //
  // Two steps, because they find different things. getEntryImageRawUrl is the
  // regex fast path over raw markdown. getEntryCardImage (catchPostImage's fast
  // mode, without the markdown renderer in the bundle, #2113) adds the
  // cases the regex alone missed, a YouTube poster and a <center>-wrapped bare
  // URL, still without rendering markdown. Measured on live posts, those two
  // were 4 of 29 rows that carry no metadata image, concentrated in the video
  // communities, and stopping at the regex dropped them to /assets/noimage.png.
  //
  // Fast mode matters here because this runs on the server for every row of
  // every feed. The full lookup ends in markdown2Html plus a DOM parse, and on
  // a long body with no image at all that is hundreds of milliseconds of
  // synchronous CPU per row: one feed of such rows held a server's event loop
  // for five seconds, stalling every other request on that process. The one
  // class fast mode gives up is an ambiguous markdown image URL (one containing
  // a parenthesis), which the card then shows without a thumbnail.
  //
  // getEntryCardImage(0, 0) returns the proxied /p/ URL, and re-proxying it at card
  // size reuses the same hash rather than nesting, so the card src stays
  // byte-identical to what it was before slimming.
  return (
    getEntryImageRawUrl(entry) ?? getEntryCardImage(entry) ?? undefined
  );
}

function pickDescription(entry: Entry): string {
  // Same call the card makes, so posts keep the summary they show today. This
  // also caps an oversized author-set description before it rides the payload.
  const summary = entrySummary(entry, SLIM_SUMMARY_LENGTH);
  if (summary) {
    return summary;
  }

  // Image-only and title-only posts would otherwise render an empty summary line
  // and a ragged list; the title keeps every card the same shape.
  return entry.title?.trim() ?? "";
}

/**
 * The json_metadata keys a feed CARD reads. Everything else is dropped.
 *
 * json_metadata is author-written and unbounded: publishing clients park
 * whatever they like in it and it all rides the SSR payload. Measured over 80
 * live rows (four feeds: a community `created`, `trending`, a tag `hot` and a
 * photo community), 53% of a slim entry's json_metadata was keys nothing in
 * this app reads — `links` alone was 12 KB, then Liketu's `flow`/`images`/
 * `image_focus`, Actifit's `detailedActivity`/`step_count`/`fitbitUserId`,
 * inLeo's `hivepro`, Waivio's `wobj`, and so on. A tag feed's worst case was
 * 66%. The `image_ratios`/`canonical_url`/`ai_tools`/`pinned_reply`/`speak`
 * keys DO have readers, but all of them are entry-page or sitemap paths, which
 * read the post's own (never-slimmed) query.
 *
 * A whitelist rather than a blocklist on purpose: the set of keys a card reads
 * is knowable and small, the set an author can invent is not, so the next
 * frontend to publish a novel metadata blob costs this page nothing.
 *
 * Kept here, in the queryFn, so server and client produce identical entries —
 * the same reason the body goes here. The derived keys (`description`, `image`,
 * `location`) are written below and so are listed too.
 */
export const CARD_METADATA_KEYS = [
  // Written by the slim step itself, read by the card.
  "description", // entry-summary.ts -> the card's summary line
  "image", // catchPostImage / getEntryCardImageRawUrl -> the card thumbnail
  "location", // use-entry-location.ts -> the location chip
  // Author-written, read by the card.
  "app", // EcencySourceBadge
  "tags", // the `tags.includes("nsfw")` gate in the nsfw/muted card content
  // Not read by a CARD, but kept for the same reason as the poll keys below:
  // this cache is shared with the entry page and the discussion list, which do
  // read them (entry-info/index.tsx passes ai_tools to the AI-tools chip,
  // discussion-item.tsx compares pinned_reply against author/permlink). A feed
  // row seeds those keys, so dropping them here would blank the chip until the
  // page's own fetch resolved. Both are small and absent on most posts.
  "ai_tools",
  "pinned_reply",
  "canonical_url", // entry-agent-format / the JSON envelope
  "image_ratios", // EntryPageStaticBody reserves the cover's box from this
  "speak", // the 3Speak video embed on the entry page
  // A poll's card shows only an icon (content_type), but the entries cache is
  // shared with the entry page and the edit prefill, which rebuild the whole
  // poll from these. They exist only on poll posts, so they cost other rows
  // nothing.
  "content_type",
  "version",
  "question",
  "choices",
  "preferred_interpretation",
  "token",
  "vote_change",
  "hide_votes",
  "hive_votes",
  "ui_hide_res_until_voted",
  "filters",
  "end_time",
  "max_choices_voted"
] as const;

/**
 * `meta` reduced to the keys above, then the derived values layered on top.
 *
 * Order matters and mirrors what the spread it replaced did: `description` is
 * always the derived one, while `image` and `location` fall back to the
 * author's own value when the slim step could not derive one.
 */
function pickCardMetadata(
  meta: Record<string, unknown>,
  derived: { description: string; thumbnail?: string; location?: unknown }
): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const key of CARD_METADATA_KEYS) {
    if (meta[key] !== undefined) {
      next[key] = meta[key];
    }
  }
  next.description = derived.description;
  if (derived.thumbnail) {
    next.image = [derived.thumbnail];
  }
  if (derived.location) {
    next.location = derived.location;
  }
  return next;
}

/**
 * One entry with its body dropped and everything a card reads derived first.
 * Entries that already have no body (search results, waves, an entry slimmed
 * twice) pass through untouched.
 */
export function slimEntry<T extends Entry>(entry: T): T {
  if (!entry || typeof entry !== "object" || typeof entry.body !== "string" || entry.body === "") {
    return entry;
  }

  // json_metadata is untrusted: a node can hand back the raw string, and a
  // publisher can write a scalar. Only a real object has keys worth reading —
  // and every derived value below was computed from the ORIGINAL entry, where
  // catchPostImage does its own parsing of a string metadata field.
  const rawMeta = entry.json_metadata;
  const meta: Record<string, unknown> =
    rawMeta && typeof rawMeta === "object" && !Array.isArray(rawMeta)
      ? (rawMeta as Record<string, unknown>)
      : {};
  const thumbnail = pickThumbnail(entry);
  const location = meta.location ?? parseEntryLocationFromBody(entry.body);

  const slimmed = {
    ...entry,
    body: "",
    json_metadata: pickCardMetadata(meta, {
      description: pickDescription(entry),
      thumbnail,
      location
    }),
    // The SDK's low-trust rule looks for an outbound link in the body. Recording
    // the answer here keeps that rule (and its precedence) in the SDK rather than
    // forking it into the web app — see core/entries/entry-moderation.ts.
    slim: { ext_link: hasExternalLink(entry.body) }
  } as T;

  // A cross-post card reads its summary and thumbnail from the nested original,
  // so the same treatment has to reach it or those cards lose both.
  if (entry.original_entry) {
    (slimmed as Entry).original_entry = slimEntry(entry.original_entry);
  }

  return slimmed;
}

/**
 * Slim one entry, or hand back exactly what arrived if that is not possible.
 *
 * This step only ever saves memory, so it must not be able to cost a page. It
 * runs inside the queryFn, where a throw rejects the whole query: on the server
 * prefetchQuery then returns undefined and the strip or the related row vanishes,
 * and on the client the feed shows its error state. All of that from one field in
 * one author-written json_metadata. The guards in pickThumbnail are the fix for
 * the shape that did it; this is the backstop for the shape nobody thought of.
 * An entry that comes back untouched still renders, it just keeps its body.
 */
function slimEntrySafely(entry: Entry): Entry {
  try {
    return slimEntry(entry);
  } catch {
    return entry;
  }
}

/** Slim a page of feed results, leaving a non-array response shape untouched. */
export function slimEntryPage<T>(page: T): T {
  if (Array.isArray(page)) {
    return page.map((item) => slimEntrySafely(item as Entry)) as unknown as T;
  }
  return page;
}

type WithQueryFn = { queryFn?: unknown; queryKey?: unknown };

function wrapQueryFn<T extends WithQueryFn>(
  options: T,
  queryKey: unknown,
  transform: <P>(page: P) => P
): T {
  const queryFn = options.queryFn;
  if (typeof queryFn !== "function") {
    return options;
  }
  return {
    ...options,
    queryKey,
    // The language hint rides on the slim rows the server produces; on the
    // client it is a no-op (see core/entries/language-hint.ts).
    queryFn: async (...args: unknown[]) =>
      annotateLanguageHints(
        transform(await (queryFn as (...a: unknown[]) => Promise<unknown>)(...args))
      )
  } as T;
}

/**
 * Wrap feed query options so their pages arrive slim, keeping the SDK's key.
 *
 * For queries whose key is only ever read by slimmed readers: the feed's infinite
 * keys, where the server prefetch, the cache read and the client hook all build
 * their options through one builder, and the promoted feed. The feed poll also
 * hand-builds the infinite key for its setQueryData merge, so that key must stay
 * exactly what the SDK produced.
 *
 * Applied to the queryFn rather than `select` on purpose: `select` runs after the
 * data is cached, so the bodies would still be dehydrated into the SSR payload and
 * still sit in the client cache. Wrapping the fetch means one slim copy exists,
 * server and client alike, and React Flight can dedupe it by reference.
 *
 * Every other option is passed through untouched.
 */
export function withSlimEntries<T extends WithQueryFn>(options: T): T {
  return wrapQueryFn(options, options.queryKey, slimEntryPage);
}

/**
 * The same, for a SINGLE-PAGE builder, whose key gets its own identity.
 *
 * `postsRankedPage` and `accountPostsPage` are read by the deck columns too, and
 * decks render `entry.body` from what they find there. A slim page cached under
 * the SDK's own key is handed straight to a deck inside the staleTime and its
 * post viewer renders an empty article, which is what issue #1556 was.
 *
 * This exists as a separate function rather than a flag on the one above because
 * a flag can be forgotten, and forgetting it is exactly that bug. There is no
 * argument here to get wrong: choosing the function names the intent, and an
 * audit checks that the choice matches the builder.
 */
export function withSlimPageEntries<T extends WithQueryFn>(options: T): T {
  const queryKey = Array.isArray(options.queryKey)
    ? [...options.queryKey, SLIM_KEY_MARKER]
    : options.queryKey;
  return wrapQueryFn(options, queryKey, slimEntryPage);
}

/** Appended to a query key that holds slim pages, so nothing else reads them. */
export const SLIM_KEY_MARKER = "slim";

/** The same, for pages that have had their votes dropped as well. */
export const CARD_ONLY_KEY_MARKER = "card-only";

/**
 * One entry reduced to what a link and a thumbnail need: no body, no votes.
 *
 * Measured on entries sampled from live traffic, `active_votes` is 54-71% of
 * what a cached page retains, several times what the body was, because every
 * `{voter, rshares}` record becomes an object. A render that shows no vote
 * state has no use for any of it.
 *
 * The count invariant is the one `strip-active-votes.ts` already keeps: the
 * records go only when a COUNT survives elsewhere, so nothing that reads a
 * number ever reads zero. An entry that carries no count keeps its votes.
 */
function cardOnlyEntry<T extends Entry>(entry: T): T {
  const slim = slimEntry(entry);
  const hasCount =
    typeof slim.stats?.total_votes === "number" || typeof slim.total_votes === "number";
  const votes = slim.active_votes;

  let next = slim;
  if (hasCount && Array.isArray(votes) && votes.length > 0) {
    next = { ...slim, active_votes: [] } as T;
  }
  // A cross-post card reads the nested original, which carries its own voters.
  if (next.original_entry) {
    const original = cardOnlyEntry(next.original_entry);
    if (original !== next.original_entry) {
      next = { ...next, original_entry: original } as T;
    }
  }
  return next;
}

/** Card-only a page of results, with the same backstop slimEntryPage has. */
function cardOnlyEntryPage<T>(page: T): T {
  if (!Array.isArray(page)) {
    return page;
  }
  // Read as unknown[] rather than leaning on Array.isArray, whose guard narrows
  // to any[] and would leave `item` implicitly any.
  return (page as unknown[]).map((item) => {
    try {
      return cardOnlyEntry(item as Entry);
    } catch {
      return item;
    }
  }) as unknown as T;
}

/**
 * For a single-page builder feeding a render that displays NO vote state.
 *
 * Today that is the landing page's trending strip and the entry page's related
 * footer: both render a title, an author and a thumbnail, and neither has a
 * vote button, a payout or a vote count anywhere in it. Under
 * `withSlimPageEntries` they still hold every voter record of every row they
 * list, for the whole gc window, to draw a list of links.
 *
 * Its own key marker, not the slim one. A slim reader expects an entry that
 * still knows who voted on it, and handing it one that does not is the same
 * class of bug as #1556. Nothing may read this key but the render that wrote it.
 */
export function withCardOnlyPageEntries<T extends WithQueryFn>(options: T): T {
  const queryKey = Array.isArray(options.queryKey)
    ? [...options.queryKey, CARD_ONLY_KEY_MARKER]
    : options.queryKey;
  return wrapQueryFn(options, queryKey, cardOnlyEntryPage);
}
