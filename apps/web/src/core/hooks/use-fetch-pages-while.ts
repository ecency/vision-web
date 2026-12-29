"use client";

import type { QueryKey, UseInfiniteQueryResult } from "@tanstack/react-query";
import { useEffect } from "react";

type Pages = Pick<
  UseInfiniteQueryResult,
  | "data"
  | "hasNextPage"
  | "isFetching"
  | "isFetchNextPageError"
  | "isPlaceholderData"
  | "fetchStatus"
  | "fetchNextPage"
  | "refetch"
>;

/** The rows of a list are read ten at a time, and in big pages to look for one among all. */
export const rowsPerPage = (search: string) => (search ? 100 : 10);

/** The rows stay on screen while pages of another size are read, unless they are another account's.
 * The keys of the lists end with the account and the size of a page. */
export const keepRowsOf =
  (username: string | undefined) =>
  <T>(rows: T | undefined, query?: { queryKey: QueryKey }) =>
    query?.queryKey.at(-2) === username ? rows : undefined;

/**
 * Goes on through the pages of a list for as long as something is looked for. A page that can
 * not be loaded ends it, or it would be asked for again without an end.
 */
export function useFetchPagesWhile(
  {
    data,
    hasNextPage,
    isFetching,
    isFetchNextPageError,
    isPlaceholderData,
    fetchStatus,
    fetchNextPage,
    refetch
  }: Pages,
  wanted: boolean
) {
  const goesOn = wanted && hasNextPage && !isFetchNextPageError;

  useEffect(() => {
    if (goesOn && !isFetching) {
      fetchNextPage();
    }
    // A page that comes at once may never show as being fetched, but it is new data.
  }, [goesOn, isFetching, data, fetchNextPage]);

  // Deleting a row cancels the pages on their way, and one that never came is not asked for again.
  const isCancelled = wanted && isPlaceholderData && fetchStatus === "idle";
  useEffect(() => {
    if (isCancelled) {
      refetch();
    }
  }, [isCancelled, refetch]);

  /** Whether the answer may still be on a page to come. */
  return goesOn || (wanted && isPlaceholderData);
}
