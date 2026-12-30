import { CONFIG, QueryKeys } from "@/modules/core";
import { InfiniteData, infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { Entry } from "../types";
import { filterDmcaEntry } from "../utils/filter-dmca-entries";
import { bridgeV2Call, getPostsRanked, withOriginals } from "@/modules/bridge";
import { normalizeEntries } from "../utils/normalize-entry";

type PageParam = {
  author: string | undefined;
  permlink: string | undefined;
};

interface GetPostsRankedOptions {
  /** false: rows only, no get_post per cross-post. */
  resolvePosts?: boolean;
}

/**
 * `select` runs on every render, and React Query only reuses its previous
 * result when both the data and the select function are unchanged. These
 * options are rebuilt on each render, so an inline arrow would be a new
 * function every time and every page would be re-sorted on every render.
 * One stable function per sort keeps that memoization working.
 */
const displaySelects = new Map<
  string,
  (data: InfiniteData<Entry[], PageParam>) => InfiniteData<Entry[], PageParam>
>();

function displaySelect(sort: string) {
  let select = displaySelects.get(sort);
  if (!select) {
    select = (data) => ({
      ...data,
      pages: data.pages.map((page) => orderForDisplay(page, sort)),
    });
    displaySelects.set(sort, select);
  }
  return select;
}

/**
 * Display order for one page.
 *
 * Pinned entries are captured before the created-date sort: the bridge surfaces
 * them at the head of the response in the community moderators' chosen order,
 * which the sort would scatter by age. Every pin is kept, since an earlier
 * post-sort find() kept one and silently dropped the rest, so multi-pin
 * communities never displayed their other pinned posts. Pins only occur on the
 * first page, cursor pages return none, so this is a no-op elsewhere.
 *
 * Applied in `select` rather than in the query function so it cannot reach the
 * pagination cursor.
 */
function orderForDisplay(page: Entry[], sort: string): Entry[] {
  const pinned = page.filter((entry) => entry.stats?.is_pinned);
  const rest = page.filter((entry) => !entry.stats?.is_pinned);

  if (sort === "hot") {
    return [...pinned, ...rest];
  }

  const byCreated = [...rest].sort(
    (a, b) => new Date(b.created).getTime() - new Date(a.created).getTime()
  );
  return [...pinned, ...byCreated];
}

export function getPostsRankedInfiniteQueryOptions(
  sort: string,
  tag: string,
  limit = 20,
  observer = "",
  enabled = true,
  { resolvePosts = true }: GetPostsRankedOptions = {}
) {
  const listKey = QueryKeys.posts.postsRanked(sort, tag, limit, observer);
  return infiniteQueryOptions<
    Entry[],
    Error,
    InfiniteData<Entry[], PageParam>,
    (string | number)[],
    PageParam
  >({
    // Unresolved rows lack original_entry, so they must not share a cache
    // entry with resolved ones.
    queryKey: resolvePosts ? listKey : [...listKey, "unresolved"],
    queryFn: async ({ pageParam, signal }: { pageParam: PageParam; signal: AbortSignal }) => {
      // A taken-down tag serves NOTHING, not everything. Blanking it here used
      // to leave `tag: ""`, which the bridge reads as "any tag", so the hub of
      // a tag under takedown answered with the whole site's ranked feed. That
      // was invisible while route handlers had no lists loaded; it is not any
      // more (#1862).
      // `tag &&` guards the global feeds: the patterns are compiled unanchored
      // and every untagged caller passes "", so a pattern that also matched the
      // empty string would empty the whole site rather than one hub.
      if (tag && CONFIG.dmcaTagRegexes.some((regex) => regex.test(tag))) {
        return [];
      }

      const response = await bridgeV2Call<Entry[] | null>("get_ranked_posts", {
        sort,
        start_author: pageParam.author,
        start_permlink: pageParam.permlink,
        limit,
        tag,
        observer,
      }, signal);

      if (response === null || response === undefined) {
        return [];
      }

      if (!Array.isArray(response)) {
        throw new Error(
          `[SDK] get_ranked_posts returned ${typeof response} for sort=${sort}`
        );
      }

      // Kept in the bridge's own order. getNextPageParam takes the cursor from
      // the last entry of the page this returns, and the bridge continues from
      // that entry in ITS ranking, so reordering here made the next request
      // start from the middle of the previous ranked page: for trending, payout
      // and muted the last entry by date is not the last entry by rank, and
      // scrolling repeated some posts and skipped others. Display order is
      // applied in `select`, which React Query runs after pagination.
      const rows = normalizeEntries(response, observer);
      return filterDmcaEntry(resolvePosts ? await withOriginals(rows, observer, signal) : rows);
    },
    select: displaySelect(sort),
    enabled,
    initialPageParam: {
      author: undefined,
      permlink: undefined,
    } as PageParam,
    getNextPageParam: (lastPage: Entry[]) => {
      // React Query reads "there is no next page" from undefined alone, so
      // returning an object here always left it true. An infinite list
      // then keeps calling fetchNextPage at the end of the feed, appending an
      // empty page each time: the query state churns and the cache grows for as
      // long as the reader sits at the bottom.
      const last = lastPage?.[lastPage.length - 1];
      if (!last) {
        return undefined;
      }

      return { author: last.author, permlink: last.permlink };
    },
  });
}

export function getPostsRankedQueryOptions(
  sort: string,
  start_author: string = "",
  start_permlink: string = "",
  limit: number = 20,
  tag: string = "",
  observer: string = "",
  enabled = true,
  { resolvePosts = true }: GetPostsRankedOptions = {}
) {
  const pageKey = QueryKeys.posts.postsRankedPage(sort, start_author, start_permlink, limit, tag, observer);
  return queryOptions({
    // Unresolved rows lack original_entry, so they must not share a cache
    // entry with resolved ones.
    queryKey: resolvePosts ? pageKey : ([...pageKey, "unresolved"] as unknown as typeof pageKey),
    enabled,
    queryFn: async ({ signal } = {} as any) => {
      // A taken-down tag serves NOTHING, not everything. Blanking it here used
      // to leave `tag: ""`, which the bridge reads as "any tag", so the hub of
      // a tag under takedown answered with the whole site's ranked feed. That
      // was invisible while route handlers had no lists loaded; it is not any
      // more (#1862).
      // `tag &&` guards the global feeds: the patterns are compiled unanchored
      // and every untagged caller passes "", so a pattern that also matched the
      // empty string would empty the whole site rather than one hub.
      if (tag && CONFIG.dmcaTagRegexes.some((regex) => regex.test(tag))) {
        return [];
      }

      const response = await getPostsRanked(
        sort,
        start_author,
        start_permlink,
        limit,
        tag,
        observer,
        signal,
        resolvePosts
      );

      return filterDmcaEntry(response ?? []) as Entry[];
    },
  });
}
