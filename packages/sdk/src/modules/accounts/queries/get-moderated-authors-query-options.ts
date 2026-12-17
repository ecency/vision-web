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

interface ModerationListState {
  namesByList: Record<string, string[]>;
  // A legacy flat cache cannot identify which list supplied each name.
  // Retain it conservatively until both lists have answered at least once.
  unattributed: string[];
}

const listKey = ({ observer, follow_type }: (typeof MODERATION_LISTS)[number]) =>
  `${observer}/${follow_type}`;

/**
 * Accounts on any of the moderation lists, as one list of names.
 *
 * A list that fails to load (callRPC has already tried the other nodes), or
 * answers with an invalid list, does not fail the whole query.
 * Keep the last successful names for that list only: an outage is not a
 * delisting. When every list fails the query throws instead of caching an
 * empty list, and the next thread mount asks again.
 */
export function getModeratedAuthorsQueryOptions() {
  return queryOptions({
    queryKey: QueryKeys.accounts.moderatedAuthors(),
    queryFn: async ({ client, queryKey, signal }): Promise<string[]> => {
      const legacyNames = client.getQueryData<string[]>(queryKey) ?? [];
      // Keep the existing public string[] cache and return type. The separate
      // cache carries source membership, shared across observers of this client.
      const sourceKey = QueryKeys.accounts.moderatedAuthorLists();
      // The nested query has exactly one owner: the public query. Propagate
      // cancellation before a replacement public fetch can join stale work.
      // TanStack cancels the nested retryer synchronously, so a late RPC
      // response cannot overwrite a newer source snapshot.
      const cancelSources = () => {
        void client.cancelQueries({ queryKey: sourceKey, exact: true });
      };
      signal.addEventListener("abort", cancelSources, { once: true });
      try {
        // Older browser AbortSignals may not implement throwIfAborted.
        if (signal.aborted) {
          throw signal.reason ?? new Error("Moderation list refresh cancelled");
        }
        const state = await client.fetchQuery({
          queryKey: sourceKey,
          queryFn: async ({ client, queryKey }): Promise<ModerationListState> => {
            const previous = client.getQueryData<ModerationListState>(queryKey);
            const results = await Promise.allSettled(
              MODERATION_LISTS.map(async (params) => {
                const rows = await callRPC("bridge.get_follow_list", { ...params });
                if (!Array.isArray(rows)) {
                  throw new Error(`Unexpected ${params.observer} ${params.follow_type} list`);
                }
                // A successful snapshot must describe the whole list. Dropping
                // invalid rows would turn a damaged response into delistings.
                const names: string[] = [];
                for (const row of rows) {
                  if (typeof row?.name !== "string" || row.name.trim().length === 0) {
                    throw new Error(`Unexpected ${params.observer} ${params.follow_type} list row`);
                  }
                  names.push(row.name);
                }
                return names;
              })
            );

            if (results.every((result) => result.status === "rejected")) {
              throw new Error("Failed to load the moderation lists");
            }

            const namesByList = { ...previous?.namesByList };
            for (const [index, result] of results.entries()) {
              if (result.status === "fulfilled") {
                namesByList[listKey(MODERATION_LISTS[index])] = [
                  ...new Set(result.value),
                ];
              }
            }
            const allListsKnown = MODERATION_LISTS.every((params) => listKey(params) in namesByList);
            return {
              namesByList,
              unattributed: allListsKnown ? [] : previous?.unattributed ?? legacyNames,
            };
          },
          // Refresh the sources whenever the public query actually refetches.
          staleTime: 0,
          retry: false,
          // One fixed-size-in-key-count entry per client. It must outlive an
          // inactive side query while the public query is still observed.
          gcTime: Infinity,
        });

        // Older browser AbortSignals may not implement throwIfAborted.
        if (signal.aborted) {
          throw signal.reason ?? new Error("Moderation list refresh cancelled");
        }
        return [...new Set([
          ...MODERATION_LISTS.flatMap((params) => state.namesByList[listKey(params)] ?? []),
          ...state.unattributed,
        ])];
      } finally {
        signal.removeEventListener("abort", cancelSources);
      }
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
