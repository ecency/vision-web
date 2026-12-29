import { InfiniteData, infiniteQueryOptions } from "@tanstack/react-query";
import { callRPC } from "@/modules/core/hive-tx";
import { RcDirectDelegation, RcDirectDelegationsResponse } from "../types/rc-direct-delegation";

type RcPage = RcDirectDelegation[];
type RcCursor = string | null;

/** The longest answer a node gives. */
const MAX_ROWS = 1000;

/**
 * Get outgoing RC delegations for an account
 *
 * @param username - Account name to get delegations for
 * @param limit - Number of delegations per page
 */
export function getOutgoingRcDelegationsInfiniteQueryOptions(username: string, limit = 100) {
  // A node starts with the account it is given: every page after the first one asks for one row more,
  // and leaves the first out.
  const nextLimit = Math.min(limit + 1, MAX_ROWS);

  return infiniteQueryOptions<
    RcPage,
    Error,
    InfiniteData<RcPage, RcCursor>,
    (string | number)[],
    RcCursor
  >({
    queryKey: ["wallet", "outgoing-rc-delegations", username, limit],
    initialPageParam: null as RcCursor,

    queryFn: async ({ pageParam }: { pageParam: RcCursor }) => {
      const response = await callRPC("rc_api.list_rc_direct_delegations", {
          start: [username, pageParam ?? ""],
          limit: pageParam ? nextLimit : limit,
        })
        .then((r: any) => r as RcDirectDelegationsResponse);

      let delegations: RcDirectDelegation[] = response.rc_direct_delegations || [];

      // Filter out the starting delegation when paginating
      if (pageParam) {
        delegations = delegations.filter((delegation) => delegation.to !== pageParam);
      }

      return delegations;
    },

    getNextPageParam: (lastPage: RcPage, _pages, lastPageParam): RcCursor => {
      const full = lastPageParam ? nextLimit - 1 : limit;
      return lastPage.length > 0 && lastPage.length >= full ? lastPage[lastPage.length - 1].to : null;
    },
  });
}
