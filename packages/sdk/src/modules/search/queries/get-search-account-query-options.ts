import { queryOptions } from "@tanstack/react-query";
import { QueryKeys } from "@/modules/core";
import { getProfiles } from "@/modules/bridge";
import { Profile } from "@/modules/accounts/types";
import { accountNamePrefix, lookupAccountNames } from "@/modules/accounts/queries/lookup-request";

export function getSearchAccountQueryOptions(q: string, limit = 5) {
  const normalized = accountNamePrefix(q);

  return queryOptions({
    queryKey: QueryKeys.search.account(normalized, limit),
    queryFn: async (): Promise<Profile[]> => {
      const usernames = await lookupAccountNames(normalized, limit);

      if (usernames.length === 0) {
        return [];
      }

      return getProfiles(usernames);
    },
    enabled: !!normalized,
  });
}
