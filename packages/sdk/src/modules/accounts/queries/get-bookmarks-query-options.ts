import { CONFIG, getBoundFetch, normalizeToWrappedResponse, QueryKeys } from "@/modules/core";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { AccountBookmark } from "../types";

const FULL_LIST_PAGE_SIZE = 100;

async function fetchBookmarksPage(
  code: string,
  offset: number,
  limit: number,
  signal?: AbortSignal
) {
  const fetchApi = getBoundFetch();
  const response = await fetchApi(
    `${CONFIG.privateApiHost}/private-api/bookmarks?format=wrapped&offset=${offset}&limit=${limit}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code }),
      signal,
    }
  );

  if (!response.ok) {
    throw new Error(`Failed to fetch bookmarks: ${response.status}`);
  }

  return normalizeToWrappedResponse<AccountBookmark>(await response.json(), limit);
}

/**
 * All bookmarks of the user, to tell whether one post is among them. A list on screen reads
 * page by page with {@link getBookmarksInfiniteQueryOptions}.
 */
export function getBookmarksQueryOptions(
  activeUsername: string | undefined,
  code: string | undefined
) {
  return queryOptions({
    queryKey: QueryKeys.accounts.bookmarks(activeUsername),
    enabled: !!activeUsername && !!code,
    queryFn: async ({ signal }) => {
      if (!activeUsername || !code) {
        throw new Error("[SDK][Accounts][Bookmarks] – missing auth");
      }

      const bookmarks: AccountBookmark[] = [];
      while (true) {
        const { data, pagination } = await fetchBookmarksPage(
          code,
          bookmarks.length,
          FULL_LIST_PAGE_SIZE,
          signal
        );
        bookmarks.push(...data);
        if (!pagination.has_next || data.length === 0) {
          return bookmarks;
        }
      }
    },
  });
}

export function getBookmarksInfiniteQueryOptions(
  activeUsername: string | undefined,
  code: string | undefined,
  limit: number = 10
) {
  return infiniteQueryOptions({
    queryKey: QueryKeys.accounts.bookmarksInfinite(activeUsername, limit),
    queryFn: async ({ pageParam = 0 }) => {
      if (!activeUsername || !code) {
        return {
          data: [],
          pagination: {
            total: 0,
            limit,
            offset: 0,
            has_next: false,
          },
        };
      }

      return fetchBookmarksPage(code, pageParam, limit);
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) => {
      if (lastPage.pagination.has_next) {
        return lastPage.pagination.offset + lastPage.pagination.limit;
      }
      return undefined;
    },
    enabled: !!activeUsername && !!code,
  });
}
