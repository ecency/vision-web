import { queryOptions } from "@tanstack/react-query";
import { QueryKeys } from "@/modules/core";
import { getCommunityRecapRequest, getRecapRequest } from "../api";

/**
 * Public year recaps. The API caches them for a few minutes (short, so an
 * owner's hide takes effect quickly), so staleTime stays inside that window.
 * A missing recap (hidden, not eligible) is a result, not an error: only a
 * failed request throws, which is what the page offers a retry for.
 */
export function getRecapQueryOptions(year: number, account: string | undefined) {
  const name = account?.replace(/^@/, "").toLowerCase() ?? "";
  return queryOptions({
    queryKey: QueryKeys.recap.account(year, name),
    queryFn: async () => {
      // prefetchQuery and fetchQuery ignore `enabled`
      if (!name) throw new Error("[SDK][Recap] account is required");
      return getRecapRequest(year, name);
    },
    enabled: !!name,
    staleTime: 60 * 1000
  });
}

export function getCommunityRecapQueryOptions(year: number, community: string | undefined) {
  const name = community?.toLowerCase() ?? "";
  return queryOptions({
    queryKey: QueryKeys.recap.community(year, name),
    queryFn: async () => {
      if (!name) throw new Error("[SDK][Recap] community is required");
      return getCommunityRecapRequest(year, name);
    },
    enabled: !!name,
    staleTime: 60 * 1000
  });
}
