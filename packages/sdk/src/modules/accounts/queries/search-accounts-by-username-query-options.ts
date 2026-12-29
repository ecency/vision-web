import { QueryKeys } from "@/modules/core";
import { queryOptions } from "@tanstack/react-query";
import { accountNamePrefix, lookupAccountNames } from "./lookup-request";

export function getSearchAccountsByUsernameQueryOptions(
  query: string,
  limit = 5,
  excludeList: string[] = []
) {
  const prefix = accountNamePrefix(query);

  return queryOptions({
    queryKey: QueryKeys.accounts.search(prefix, excludeList, limit),
    enabled: !!prefix,
    queryFn: async () => {
      const response = await lookupAccountNames(prefix, limit);
      return response.filter((item) =>
        excludeList.length > 0 ? !excludeList.includes(item) : true
      );
    },
  });
}
