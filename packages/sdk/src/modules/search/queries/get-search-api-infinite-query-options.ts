import { infiniteQueryOptions } from "@tanstack/react-query";
import { CONFIG, INTERNAL_API_TIMEOUT_MS, withTimeoutSignal, QueryKeys } from "@/modules/core";
import { SearchResponse } from "../types/search-response";
import { parseSearchResponse } from "../parse-json-response";
import { readSearchPage } from "../read-search-page";
import { searchRetryPolicy } from "../retry-policy";

export function getSearchApiInfiniteQueryOptions(
  q: string,
  sort: string,
  hideLow: boolean,
  since?: string,
  votes?: number,
  includeNsfw?: boolean
) {
  const queryKey = QueryKeys.search.api(q, sort, hideLow, since, votes, includeNsfw);

  return infiniteQueryOptions({
    queryKey,
    queryFn: async ({ pageParam, signal, client }) => {
      interface SearchApiPayload {
        q: string;
        sort: string;
        hide_low: boolean;
        since?: string;
        votes?: number;
        include_nsfw?: number;
      }

      const payload: SearchApiPayload = { q, sort, hide_low: hideLow };

      if (since) {
        payload.since = since;
      }
      if (votes !== undefined) {
        payload.votes = votes;
      }
      if (includeNsfw) {
        payload.include_nsfw = 1;
      }

      const read = async (scroll_id?: string) => {
        const response = await fetch(CONFIG.privateApiHost + "/search-api/search", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Ecency-Client": CONFIG.clientId,
          },
          body: JSON.stringify({ ...payload, scroll_id }),
          signal: withTimeoutSignal(INTERNAL_API_TIMEOUT_MS, signal),
        });

        // Keeps the backend's own explanation of a rejected query on the error
        // (status + body), instead of collapsing it to a status code.
        return parseSearchResponse(response);
      };

      return readSearchPage(read, pageParam, queryKey, client);
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage: SearchResponse) => lastPage?.scroll_id,
    enabled: !!q,
    retry: searchRetryPolicy,
  });
}
