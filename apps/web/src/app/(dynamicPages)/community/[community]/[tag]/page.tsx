import { getCommunityCache } from "@/core/caches";
import { redirect } from "next/navigation";
import { prefetchGetPostsFeedQuery } from "@/api/queries";
import { EntryListContent } from "@/features/shared/entry-list-content";
import { EntryArchivePager } from "@/features/shared/entry-archive-pager";
import { LinearProgress } from "@/features/shared/linear-progress";
import { dehydrate, HydrationBoundary, InfiniteData } from "@tanstack/react-query";
import { getQueryClient, prefetchRequired } from "@/core/react-query";
import { cookies } from "next/headers";
import { ACTIVE_USER_COOKIE_NAME } from "@/consts";
import { stripAnonEntryCacheInPlace } from "@/core/react-query/strip-active-votes";
import { Metadata, ResolvingMetadata } from "next";
import { generateCommunityMetadata } from "@/app/(dynamicPages)/community/[community]/_helpers";
import { CommunityContentSearch } from "../_components/community-content-search";
import { CommunityContentSearchData } from "../_components/community-content-search-data";
import { ProfileEntriesLayout } from "@/app/(dynamicPages)/profile/[username]/_components/profile-entries-layout";
import { CommunityContentInfiniteList } from "../_components/community-content-infinite-list";
import { Entry, SearchResponse } from "@/entities";
import {
  cursorToken,
  fetchRankedCursorPage,
  isArchivableFilter,
  olderCursorToken,
  parseArchiveCursor
} from "@/features/seo/ranked-archive";
import { JsonLd, buildBreadcrumbJsonLd } from "@/features/structured-data";
import { getServerAppBase } from "@/utils/server-app-base";
import defaults from "@/defaults";

type Page = Entry[] | SearchResponse;

interface Props {
  params: Promise<{ tag: string; community: string }>;
  searchParams: Promise<Record<string, string>>;
}

export async function generateMetadata(props: Props, parent: ResolvingMetadata): Promise<Metadata> {
  const { community, tag } = await props.params;
  const { before } = await props.searchParams;
  const cursor = isArchivableFilter(tag) ? parseArchiveCursor(before) : null;
  return generateCommunityMetadata(community, tag, cursor ? cursorToken(cursor) : undefined);
}

function pageToEntries(p: Page): Entry[] {
  if (Array.isArray(p)) return p;
  // Adjust these fallbacks to match your SearchResponse shape
  return (p as any).items ?? (p as any).results ?? [];
}

export default async function CommunityPostsPage({ params, searchParams }: Props) {
  const { community, tag } = await params;
  const { before, q } = await searchParams;

  // What was typed in the search box: its results take the place of the feed.
  if (q && isArchivableFilter(tag)) {
    const communityData = await prefetchRequired(getCommunityCache(community));
    return (
      <HydrationBoundary state={dehydrate(getQueryClient())}>
        {/* The same key as above the feed: the box and the focus in it stay when one replaces the other. */}
        <div key="search" className="searchProfile">
          <CommunityContentSearch community={communityData} filter={tag} />
        </div>
        <CommunityContentSearchData community={communityData} query={q} />
      </HydrationBoundary>
    );
  }

  // Anonymous visitors never read active_votes (isVoted is logged-in-only and the
  // votes dialog fetches on demand), and it is ~30% of this document. Strip the
  // cache IN PLACE so the dehydrated state and the entries prop stay one
  // reference — separate clones would make Flight serialize every post twice.
  const loggedInUser = (await cookies()).get(ACTIVE_USER_COOKIE_NAME)?.value;
  const basePath = `/${tag}/${community}`;
  const cursor = isArchivableFilter(tag) ? parseArchiveCursor(before) : null;

  // Cursor archive page: one O(1) fetch of the 20 posts older than the cursor,
  // fully server-rendered (no infinite scroll) with a crawlable pager.
  if (cursor) {
    const [communityData, archive] = await Promise.all([
      prefetchRequired(getCommunityCache(community)),
      fetchRankedCursorPage(tag, community, cursor)
    ]);
    if (archive.entries.length === 0) return redirect(basePath); // stale cursor
    const archiveEntries = stripAnonEntryCacheInPlace(
      getQueryClient(),
      archive.entries,
      loggedInUser
    );

    return (
      <HydrationBoundary state={dehydrate(getQueryClient())}>
        <ProfileEntriesLayout
          section={tag}
          username={community}
          after={
            <EntryArchivePager
              basePath={basePath}
              olderCursor={archive.nextCursor ? cursorToken(archive.nextCursor) : null}
              showLatest={true}
            />
          }
        >
          <EntryListContent
            community={communityData}
            username={community}
            isPromoted={false}
            entries={archiveEntries}
            loading={false}
            sectionParam={tag}
          />
        </ProfileEntriesLayout>
      </HydrationBoundary>
    );
  }

  // A missing community is notFound(); a lookup that failed throws a retryable
  // lookup-unavailable error instead (prefetchRequired).
  const [communityData, data, base] = await Promise.all([
    prefetchRequired(getCommunityCache(community)),
    prefetchGetPostsFeedQuery(tag, community),
    getServerAppBase()
  ]);

  if (!data || !Array.isArray(data.pages) || data.pages.length === 0) {
    return null;
  }

  const feed = stripAnonEntryCacheInPlace(getQueryClient(), data, loggedInUser);
  const flatEntries = feed.pages.flatMap(pageToEntries);
  // Crawlable "Older" entry into the cursor chain — `created` only (the SDK
  // re-sorts processed pages by date, so trending/hot cursors would not match
  // bridge rank order, and the created chain already reaches every post).
  // The SDK now keeps every pinned entry, so the processed page length equals
  // the raw page length and the plain full-page gate is exact.
  const firstPage = pageToEntries((data as InfiniteData<Page, unknown>).pages[0]);
  const olderCursor = tag === "created" ? olderCursorToken(firstPage) : null;

  // Desktop SERPs replace the URL-derived trail ("ecency.com > created >
  // hive-NNNNN") with this breadcrumb ("Home > Community Title"). Skipped when
  // the community has no human title — a trail must never surface the raw
  // hive-NNNNN machine id (same policy as buildEntryBreadcrumbs).
  const cleanBase = base.replace(/\/+$/, "");
  const communityTitle = communityData.title?.trim();
  const breadcrumbJsonLd = communityTitle
    ? buildBreadcrumbJsonLd([
        { name: defaults.name, url: cleanBase },
        { name: communityTitle, url: `${cleanBase}/created/${community}` }
      ])
    : null;

  return (
    <HydrationBoundary state={dehydrate(getQueryClient())}>
      {breadcrumbJsonLd && <JsonLd data={breadcrumbJsonLd} />}
      {data.pages.length === 0 ? <LinearProgress /> : null}

      {isArchivableFilter(tag) && data.pages.length > 0 && (
        <div key="search" className="searchProfile">
          <CommunityContentSearch community={communityData} filter={tag} />
        </div>
      )}

      <ProfileEntriesLayout
        section={tag}
        username={community}
        after={
          olderCursor && (
            <EntryArchivePager basePath={basePath} olderCursor={olderCursor} showLatest={false} />
          )
        }
      >
        <EntryListContent
          community={communityData}
          username={community}
          isPromoted={false}
          entries={flatEntries}
          loading={false}
          sectionParam={tag}
          showEmptyPlaceholder={false}
        />
        <CommunityContentInfiniteList
          community={communityData}
          section={tag}
          initialEntryAuthors={flatEntries.map((entry) => entry.author)}
        />
      </ProfileEntriesLayout>
    </HydrationBoundary>
  );
}
