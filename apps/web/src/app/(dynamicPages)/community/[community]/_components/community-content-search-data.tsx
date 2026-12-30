"use client";

import { useMemo } from "react";
import { DetectBottom, LinearProgress, SearchListItem } from "@/features/shared";
import i18next from "i18next";
import { getSearchApiInfiniteQueryOptions } from "@ecency/sdk";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Community, SearchResult } from "@/entities";
import { useBottomPagination } from "@/core/hooks/use-bottom-pagination";
import { ListLoadError } from "@/features/shared/list-load-error";

interface Props {
  community: Community;
  query: string;
}

export function CommunityContentSearchData({ query, community }: Props) {
  const result = useInfiniteQuery(
    getSearchApiInfiniteQueryOptions(`${query} category:${community.name}`, "newest", false)
  );
  const { data, isError, isFetching, isFetchNextPageError } = result;
  const loadMore = useBottomPagination(result);

  // The SDK's SearchResult is a subset of the app's; the API returns the full shape.
  const hits = useMemo(
    () => (data?.pages.flatMap((page) => page.results) ?? []) as unknown as SearchResult[],
    [data]
  );

  return (
    <>
      {hits.length > 0 && (
        <div className="search-list">
          {hits.map((res) => (
            <SearchListItem key={`${res.author}-${res.permlink}-${res.id}`} res={res} />
          ))}
        </div>
      )}
      {isFetching && <LinearProgress />}
      {isFetchNextPageError && !isFetching && <ListLoadError isRest={true} onRetry={loadMore} />}
      {hits.length === 0 && !isFetching && (
        <div role={isError ? "alert" : "status"}>
          {i18next.t(isError ? "search-comment.error-failed" : "g.no-matches")}
        </div>
      )}
      <DetectBottom onBottom={loadMore} />
    </>
  );
}
