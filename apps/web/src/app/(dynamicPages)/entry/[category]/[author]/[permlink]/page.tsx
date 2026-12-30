import { Suspense } from "react";
import { prefetchQuery, getQueryClient } from "@/core/react-query";
import { getProfilesQueryOptions, QueryKeys } from "@ecency/sdk";
import { buildPictureSources, IMAGE_SIZES } from "@ecency/render-helper";
import { entryLcpMatch, entryLcpPreload } from "@/app/(dynamicPages)/entry/_helpers/entry-lcp-match";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { EntryPageContentClient } from "@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-page-content-client";
import { EntryPageContentSSR } from "@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-page-content-ssr";
import { EntryPageBreadcrumb } from "./_components/entry-page-breadcrumb";
import { buildEntryBreadcrumbs } from "./_components/entry-breadcrumbs";
import { EntryRelatedFooter } from "./_components/entry-related-footer";
import { dehydrate, defaultShouldDehydrateQuery, HydrationBoundary } from "@tanstack/react-query";
import type { Query } from "@tanstack/react-query";
import { cookies } from "next/headers";
import { ACTIVE_USER_COOKIE_NAME } from "@/consts";
import { stripAnonEntryCacheInPlace } from "@/core/react-query/strip-active-votes";
import { Metadata, ResolvingMetadata } from "next";
import { notFound, redirect } from "next/navigation";
import { generateEntryMetadata, prefetchCrossPostOriginal } from "../../../_helpers";
import defaults from "@/defaults.json";
import { getServerAppBase } from "@/utils/server-app-base";
import { entryCanonical } from "@/utils/entry-canonical";
import { withoutDeclaredCanonical } from "@/utils/entry-indexability";
import { safeDecodeURIComponent } from "@/utils/safe-decode-uri";
import { JsonLd, buildArticleJsonLd, buildBreadcrumbJsonLd } from "@/features/structured-data";
import { WaveHosts } from "@/features/waves/enums";
import {
  EntryPageContextProvider,
  EntryPageCrossPostHeader,
  EntryPageEditHistory,
  EntryRenderBoundary,
  MdHandler
} from "./_components";
import { EntryNotFoundFallback } from "./_components/entry-not-found-fallback";
import { DeletedPostScreen } from "./_components/deleted-post-screen";
import { EntryPageDiscussionsWrapper } from "./_components/entry-page-discussions-wrapper";

interface Props {
  params: Promise<{ author: string; permlink: string; category: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}

/**
 * generateMetadata reads the entry from the same bridge query as this page, and
 * for a reply two or more levels deep also reads `condenser_api.get_content`,
 * the only source of root_author / root_permlink — bridge.get_post returns them
 * empty, and the canonical logic needs them to point such a reply at its
 * discussion root and to detect container/wave trees. That fetch lands in the
 * same request-scoped query cache the page dehydrates, so a SECOND full copy of
 * the entry (post body and voter array included) was being serialized to the
 * client purely as a side effect of building <head> tags. Nothing on this route
 * reads that query client-side; the page renders from the bridge copy.
 *
 * Dropping it at the dehydration boundary is deterministic, unlike removing the
 * query after use — generateMetadata and the page render share a request but
 * their order is not guaranteed.
 */
// The scope segments of a posts.content key, derived from the SDK builder itself
// rather than assumed. Two keys are generated with different arguments and the
// common leading segments are taken — those are exactly the parts that do NOT
// depend on author/permlink. Nothing here hardcodes how many scope segments
// there are or where they sit, so a reshaped key (say ["posts","v2","content",…])
// still yields the right discriminator.
//
// Matching the family rather than one exact key is deliberate: it does not
// depend on generateMetadata and this page normalizing the permlink identically,
// so a future drift between them cannot silently let the duplicate copy back in.
const METADATA_CONTENT_KEY_PREFIX = (() => {
  const a = QueryKeys.posts.content("\u0000a", "\u0000b");
  const b = QueryKeys.posts.content("\u0000c", "\u0000d");
  const shared: unknown[] = [];
  for (let i = 0; i < a.length && a[i] === b[i]; i++) {
    shared.push(a[i]);
  }
  return shared;
})();

function shouldDehydrateEntryQuery(query: Query): boolean {
  const queryKey = query.queryKey as readonly unknown[];
  const isMetadataContentQuery =
    METADATA_CONTENT_KEY_PREFIX.length > 0 &&
    METADATA_CONTENT_KEY_PREFIX.every((segment, index) => queryKey[index] === segment);
  if (isMetadataContentQuery) {
    return false;
  }
  return defaultShouldDehydrateQuery(query);
}

// NOTE: this is currently INERT — the route renders dynamically regardless,
// because the component awaits `searchParams` (?raw / ?history). Verified
// against the deployed build: `prerender-manifest.json` lists 0 dynamicRoutes
// and no prerendered entry page, so nothing is ISR-cached here. Kept so the
// intent survives if the route ever becomes statically renderable again.
//
// Anonymous HTML is instead cached at the edge and in the origin SSR cache via
// the Cache-Control tier that middleware assigns by pathname.
export const revalidate = 300;

export async function generateMetadata(
  props: Props,
  _parent: ResolvingMetadata
): Promise<Metadata> {
  const { author, permlink } = await props.params;
  if (!permlink || permlink === "undefined") {
    return {};
  }
  return generateEntryMetadata(author.replace(/%40/g, ""), permlink);
}

// Deliberately NO loading.tsx on this route (nor on any ancestor segment).
// A loading module wraps the page in a Suspense boundary, and because this
// page awaits network before returning JSX that boundary streams: skeleton in
// the shell, post body in a hidden <div id="S:n"> chunk, revealed only by the
// $RC script near the end of the document. On a busy phone the parser reached
// that script seconds after the bytes had arrived (measured: skeleton at
// 1.4 s, body at 5.7-7 s on slow 4G). Without the boundary the body is plain
// shell HTML that paints as it streams. A <Suspense> around the body would
// not help either: Fizz outlines any completed boundary over 500 bytes once
// the shell has passed progressiveChunkSize (12.8 KB, and the head + navbar
// alone are ~25 KB), so the body would again ship hidden plus a swap script.
// The Suspense around EntryRelatedFooter stays because it is BELOW the body.
// Pinned by specs/app/entry-page-no-ssr-skeleton.spec.ts.
//
// Trade-offs accepted with no boundary above the body:
//  - Fizz only contains render errors at Suspense boundaries, so a throw in
//    the SSR render of the post subtree is a full-page 500 instead of the
//    skeleton plus a client retry. The known throwers are guarded at the
//    source: the markdown renderer (EntryPageStaticBody falls back to the raw
//    body), the JSON-LD image lookup, and every json_metadata reader on this
//    path (canonical_url, app.name, location, poll fields) type-checks its
//    input. Treat any new reader of json_metadata here as untrusted input.
//  - On a cold hard load (no CF/origin cached HTML, or any logged-in user)
//    nothing flushes until the entry and account fetches below resolve; the
//    skeleton used to flush the navbar at TTFB. If that ever shows up in the
//    SSR duration histogram, shorten the wait rather than re-adding a boundary.
//  - Soft navigations keep the previous page on screen until the RSC response
//    arrives; the bprogress bar mounted in client-providers is the feedback.
export default async function EntryPage({ params, searchParams }: Props) {
  const { author: username, permlink, category } = await params;
  const sParams = await searchParams;
  const isRawContent = sParams.raw !== undefined;

  const author = username.replace(/%40/g, "");
  // Anonymous requests get any active_votes stripped out of everything that
  // crosses to the client (see below); bridge v2 reads carry none to begin
  // with. The entry is read for the default observer, so its observer_vote is
  // never the viewer's: the vote button looks the viewer's own vote up
  // (useViewerVote). Reading the cookie costs nothing here: this route already
  // awaits searchParams, so it renders dynamically regardless.
  const loggedInUser = (await cookies()).get(ACTIVE_USER_COOKIE_NAME)?.value;
  // The same normalized permlink generateEntryMetadata reads with, so the two
  // share one query (one post read per render), and an encoded permlink in the
  // URL resolves to the post rather than to a miss.
  const entryQueryOptions = EcencyEntriesCacheManagement.getEntryQueryByPath(
    author,
    safeDecodeURIComponent(permlink).trim()
  );
  const [fetchedEntry, profiles] = await Promise.all([
    prefetchQuery(entryQueryOptions),
    // The author's bridge profile: the same query (same key) generateMetadata
    // reads for the noindex gate, so one render makes one profile lookup. The
    // page itself needs only the display name, for the Article JSON-LD; the
    // full chain account (balances, keys) is read on the client by the one
    // component that shows it, the hover popover. Use author from URL params so
    // this runs in parallel with the entry fetch.
    prefetchQuery(getProfilesQueryOptions([author]))
  ]);
  const authorProfile = profiles?.[0]?.metadata?.profile;

  // Strip at the SOURCE, so the render only ever has ONE entry object.
  //
  // Flight dedupes by reference, and the entry reaches the client twice — as a
  // prop in the RSC tree and inside the dehydrated React Query state. If those
  // are different objects the whole entry, post body included, is serialized
  // twice, which on a low-vote post costs more than the voter array saves.
  //
  // stripAnonEntryCacheInPlace rewrites the cache and hands back the STORED
  // object, so the prop below and the dehydrated copy are one reference. (It has
  // to return the stored one: setQueryData applies structural sharing and stores
  // a third object that is neither the previous value nor the clone given to it.)
  const entry = stripAnonEntryCacheInPlace(getQueryClient(), fetchedEntry, loggedInUser);

  // A wave is a reply to the container post of a waves account. The prefix alone says
  // nothing: anyone may name a post "wave-...".
  if (
    /^(wave|re-ecencywaves)-/.test(permlink) &&
    entry?.depth === 1 &&
    Object.values<string | undefined>(WaveHosts).includes(entry.parent_author)
  ) {
    return redirect(`/waves/${author}/${permlink}`);
  }

  if (!entry) {
    // ?history shows deleted post content via comment-history API (client-side)
    if (sParams.history !== undefined) {
      return (
        <EntryPageContextProvider>
          <DeletedPostScreen username={author} permlink={permlink} />
        </EntryPageContextProvider>
      );
    }

    // EntryNotFoundFallback polls the blockchain for freshly published posts
    // that haven't been indexed yet, then falls back to deleted post screen
    return (
      <EntryPageContextProvider>
        <div className="app-content entry-page">
          <div className="the-entry">
            <EntryNotFoundFallback username={author} permlink={permlink} />
          </div>
        </div>
      </EntryPageContextProvider>
    );
  }

  // A cross-post shows the post it points at. Everything about this page (votes,
  // comments, its menu and history, related posts) stays with the cross-post.
  const fetchedOriginal = await prefetchCrossPostOriginal(entry);
  const original =
    fetchedOriginal &&
    stripAnonEntryCacheInPlace(getQueryClient(), fetchedOriginal, loggedInUser);
  const shown = original ?? entry;

  // "Read next" and the other related columns are fetched + rendered server-side
  // inside EntryRelatedFooter (Suspense-wrapped below), so no prefetch here.

  // Preload the post's primary image as the likely LCP element, matching the
  // exact rendition the in-body <picture>/<img> will request so the preload is
  // a head start, not a double download. (getEntryImageRawUrl shares the
  // renderer's decodeImageSrc, so the proxy hash is byte-identical to the body.)
  //   - Eligible cover (static raster): the body renders <picture> and an
  //     avif-capable browser picks the avif <source>. Preload the SAME avif
  //     srcset, typed image/avif. We deliberately emit ONLY the avif preload:
  //     unlike <picture>, multiple typed image preloads do NOT "pick the first
  //     supported one" — a browser that supports both avif and webp would fetch
  //     BOTH, double-downloading the LCP on the majority of clients. (The avif
  //     srcset is the Accept-negotiated match one, but an untyped match preload
  //     would still double-fetch on webp-only browsers, which pick the pinned
  //     webp <source>.) The trade-off: the
  //     shrinking webp-only/no-avif tail (Safari 16.0–16.3, very old Chromium)
  //     skips the typed preload and instead loads the body <picture>'s webp via
  //     the in-body fetchpriority="high" <img>: no head start, but no wasted
  //     second download either.
  //   - Ineligible cover (gif/svg/extensionless/already-proxified): the body
  //     renders a bare format=match <img>, so preload that.
  //   - rawCover === null (the fast path couldn't resolve the cover URL — e.g. a
  //     parenthesized markdown image URL the MD parser bails on): emit NO preload.
  //     The body may still render an avif <picture>, so a match preload here would
  //     mismatch the avif <source> and double-download the LCP. The in-body
  //     fetchpriority="high" <img> still prioritizes the actual fetch.
  //   - A YouTube poster first in the body (#2119): the body renders it as a
  //     bare format=match <img>, so preload exactly that URL.
  const { rawCover, posterHref } = entryLcpPreload(shown);
  const coverPicture = rawCover ? buildPictureSources(rawCover) : null;
  const lcpMatch = entryLcpMatch(rawCover);

  // Structured data: only top-level posts get Article + breadcrumb. Comments
  // carry no headline of their own and would emit an invalid Article.
  // Use the canonical bare /@author/permlink URL (matches generateEntryMetadata)
  // rather than the category-prefixed path, which only 307-redirects to it.
  const base = (await getServerAppBase()).replace(/\/+$/, "");
  // The page's own canonical, never a declared third-party one: the same rule
  // as rel=canonical in generateEntryMetadata (see canonicalTarget's ⛔ note).
  const entryUrl =
    entryCanonical(withoutDeclaredCanonical(entry), base) ?? `${base}/@${entry.author}/${entry.permlink}`;
  // Breadcrumb trail shared by the visible <nav> and the BreadcrumbList JSON-LD
  // so the two never drift (and never surface a raw hive-id section).
  const breadcrumbs = buildEntryBreadcrumbs(entry, {
    siteName: defaults.name,
    base,
    entryUrl
  });

  // Nor does a cross-post: the article is the original's, at its own address.
  const structuredData = entry.parent_author || original
    ? null
    : [
        buildArticleJsonLd({ entry, account: { profile: authorProfile }, url: entryUrl, base }),
        buildBreadcrumbJsonLd(breadcrumbs.map((c) => ({ name: c.name, url: c.url })))
      ];


  // The cache was already stripped in place above, so dehydrate() emits the same
  // objects the props carry — no second strip, and no second copy.
  const hydrationState = dehydrate(getQueryClient(), {
    shouldDehydrateQuery: shouldDehydrateEntryQuery
  });

  return (
    <HydrationBoundary state={hydrationState}>
      {coverPicture ? (
        <link
          rel="preload"
          as="image"
          type="image/avif"
          imageSrcSet={coverPicture.avif}
          imageSizes={IMAGE_SIZES}
          fetchPriority="high"
        />
      ) : rawCover && lcpMatch ? (
        // Ineligible cover with a resolved raw URL → the body renders a bare
        // format=match <img>; preload its own src and srcset (#2191). (When
        // rawCover is null we intentionally emit nothing — see the comment above.)
        <link
          rel="preload"
          as="image"
          href={lcpMatch.src}
          imageSrcSet={lcpMatch.srcSet ?? undefined}
          imageSizes={lcpMatch.srcSet ? IMAGE_SIZES : undefined}
          fetchPriority="high"
        />
      ) : posterHref ? (
        <link rel="preload" as="image" href={posterHref} fetchPriority="high" />
      ) : null}
      <EntryPageContextProvider>
        <MdHandler />
        <div className="app-content entry-page">
          <div className="the-entry">
            {original && <EntryPageCrossPostHeader entry={entry} original={original} />}
            {breadcrumbs.length > 0 && <EntryPageBreadcrumb items={breadcrumbs} />}
            {structuredData && <JsonLd data={structuredData} />}
            <EntryRenderBoundary>
              <EntryPageContentSSR
                entry={entry}
                original={original}
                isRawContent={isRawContent}
                base={base}
              />
              {/* Compact 3-column related footer (Read next / From author / In
                  community): durable server-rendered internal links so crawlers
                  can reach related posts beyond the sitemap. Suspense-wrapped so
                  its bounded feed fetches stream as a later chunk instead of
                  gating the post body's flush / LCP; the anchors still ship in
                  the same streamed HTML response. */}
              {/*
                content-visibility on the two big below-fold sections keeps
                them out of the first layout/paint pass; the intrinsic-size
                hints reserve approximate scroll height until they render.
                The discussions hint matches the ANON SSR shell (heading +
                "Show N comments" button, ~150px), not loaded comments: on a
                zero-comment post an oversized hint would reserve blank space
                and visibly collapse (#1669 review). The auto keyword memoizes
                the real size after first render.
                Both wrappers start off-screen on any normal post, which is
                the precondition for content-visibility:auto to help (#1668).
              */}
              <Suspense fallback={null}>
                <div className="[content-visibility:auto] [contain-intrinsic-size:auto_600px]">
                  <EntryRelatedFooter entry={entry} />
                </div>
              </Suspense>
              <EntryPageContentClient entry={shown} />
              <div className="[content-visibility:auto] [contain-intrinsic-size:auto_150px]">
                <EntryPageDiscussionsWrapper entry={entry} category={category} />
              </div>
            </EntryRenderBoundary>
          </div>
        </div>
        <EntryPageEditHistory entry={entry} />
      </EntryPageContextProvider>
    </HydrationBoundary>
  );
}
