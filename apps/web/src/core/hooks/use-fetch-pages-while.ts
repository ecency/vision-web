"use client";

import type { UseInfiniteQueryResult } from "@tanstack/react-query";
import { useEffect } from "react";

type Pages = Pick<
  UseInfiniteQueryResult,
  "data" | "hasNextPage" | "isFetching" | "isFetchNextPageError" | "fetchNextPage"
>;

/**
 * Goes on through the pages of a list for as long as something is looked for. A page that can
 * not be loaded ends it, or it would be asked for again without an end.
 */
export function useFetchPagesWhile(
  { data, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage }: Pages,
  wanted: boolean
) {
  const goesOn = wanted && hasNextPage && !isFetchNextPageError;

  useEffect(() => {
    if (goesOn && !isFetching) {
      fetchNextPage();
    }
    // A page that comes at once may never show as being fetched, but it is new data.
  }, [goesOn, isFetching, data, fetchNextPage]);

  /** Whether the answer may still be on a page to come. */
  return goesOn;
}
