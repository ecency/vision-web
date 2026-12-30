import { queryOptions } from "@tanstack/react-query";
import { QueryKeys } from "@/modules/core";
import { accountNamePrefix, lookupAccountNames } from "./lookup-request";

/**
 * Lookup accounts by username prefix
 *
 * @param query - Username prefix to search for
 * @param limit - Maximum number of results (default: 50)
 */
export function lookupAccountsQueryOptions(query: string, limit = 50) {
  const prefix = accountNamePrefix(query);

  return queryOptions({
    queryKey: QueryKeys.accounts.lookup(prefix, limit),
    queryFn: () => lookupAccountNames(prefix, limit),
    enabled: !!prefix,
    staleTime: Infinity,
  });
}
