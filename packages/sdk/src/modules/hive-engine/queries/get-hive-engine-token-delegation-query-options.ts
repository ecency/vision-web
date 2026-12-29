import { queryOptions } from "@tanstack/react-query";
import { QueryKeys } from "@/modules/core";
import { getHiveEngineTokenDelegation } from "../requests";

/**
 * What `from` has delegated to `to` of a token, as the exact decimal string, "0" for nothing.
 * It is the most that can be taken back, so it is read again whenever it is needed.
 */
export function getHiveEngineTokenDelegationQueryOptions(from: string, to: string, symbol: string) {
  return queryOptions({
    queryKey: QueryKeys.assets.hiveEngineDelegation(from, to, symbol),
    queryFn: () => getHiveEngineTokenDelegation(from, to, symbol),
    enabled: !!from && !!to && !!symbol,
    staleTime: 0,
    refetchOnMount: "always",
  });
}
