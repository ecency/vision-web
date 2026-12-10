import { queryOptions } from "@tanstack/react-query";
import { QueryKeys } from "@/modules/core";
import { callRPC } from "@/modules/core/hive-tx";

/**
 * The on-chain lists whose accounts get their comments collapsed for every
 * reader:
 *
 * - `ecency` muted: accounts reported to Ecency. `bridge.get_discussion` already
 *   drops them for logged-out readers (observer `ecency`), but a logged-in
 *   reader is their own observer and would see them in full.
 * - `hiveio` blacklisted: accounts posting phishing lures, listed by a bot and
 *   taken off again once the account is secured. The bridge only labels these,
 *   and only for the observer `hiveio`, so no reader has them hidden.
 */
const MODERATION_LISTS = [
  { observer: "ecency", follow_type: "muted" },
  { observer: "hiveio", follow_type: "blacklisted" },
] as const;

interface FollowListRow {
  name: string;
}

/**
 * Accounts on any of the moderation lists, as one list of names.
 *
 * A list that fails to load (callRPC has already tried the other nodes), or
 * answers with something that is not a list, does not fail the whole query, so
 * one outage does not unhide the other list. Names from the previous result are
 * kept in that case: an outage is not a delisting. When every list fails the
 * query throws instead of caching an empty list, and the next thread mount
 * asks again.
 */
export function getModeratedAuthorsQueryOptions() {
  return queryOptions({
    queryKey: QueryKeys.accounts.moderatedAuthors(),
    queryFn: async ({ client, queryKey }): Promise<string[]> => {
      const results = await Promise.allSettled(
        MODERATION_LISTS.map(async (params) => {
          const rows = await callRPC("bridge.get_follow_list", { ...params });
          if (!Array.isArray(rows)) {
            throw new Error(`Unexpected ${params.observer} ${params.follow_type} list`);
          }
          return rows as FollowListRow[];
        })
      );

      const loaded = results.filter(
        (result): result is PromiseFulfilledResult<FollowListRow[]> => result.status === "fulfilled"
      );

      if (loaded.length === 0) {
        throw new Error("Failed to load the moderation lists");
      }

      const names = new Set<string>();
      for (const { value } of loaded) {
        for (const row of value) {
          if (row?.name) {
            names.add(row.name);
          }
        }
      }

      if (loaded.length < results.length) {
        for (const name of client.getQueryData<string[]>(queryKey) ?? []) {
          names.add(name);
        }
      }

      return [...names];
    },
    // The lists change a few times a day; a lure account taken off a list
    // shows normally again after this.
    staleTime: 10 * 60 * 1000,
    // Revalidate a stale list when a thread mounts again (the web app turns
    // this off by default), so a list that failed to load comes back later.
    refetchOnMount: true,
    // A comment thread waits for this list. callRPC already fails over across
    // nodes, so a retry here would only double that wait during an outage; the
    // next thread mount refetches instead.
    retry: false,
  });
}
