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

type ModerationLists = Record<string, string[]>;

// One function for every options object, so observers keep its result between renders.
const unionOfLists = (namesByList: ModerationLists) => [
  ...new Set(Object.values(namesByList).flat()),
];

/**
 * Keep names per list in the query cache, and expose their union to observers.
 * A failed or malformed response is not a delisting. Only a successful list
 * replaces its previous names; when every list fails, leave the cache intact.
 */
export function getModeratedAuthorsQueryOptions() {
  return queryOptions({
    queryKey: QueryKeys.accounts.moderatedAuthors(),
    queryFn: async ({ client, queryKey }): Promise<ModerationLists> => {
      const results = await Promise.allSettled(
        MODERATION_LISTS.map(async (params) => {
          const rows = await callRPC("bridge.get_follow_list", { ...params });
          if (!Array.isArray(rows)) {
            throw new Error(`Unexpected ${params.observer} ${params.follow_type} list`);
          }
          const names: string[] = [];
          for (const row of rows) {
            const name = typeof row?.name === "string" ? row.name.trim() : "";
            if (name.length === 0) {
              throw new Error(`Unexpected ${params.observer} ${params.follow_type} list row`);
            }
            names.push(name);
          }
          return names;
        })
      );

      if (results.every((result) => result.status === "rejected")) {
        throw new Error("Failed to load the moderation lists");
      }

      const previous = client.getQueryData<ModerationLists>(queryKey);
      const namesByList: ModerationLists = {};
      for (const [index, { observer, follow_type }] of MODERATION_LISTS.entries()) {
        const key = `${observer}/${follow_type}`;
        const result = results[index];
        const previousNames = previous?.[key];
        namesByList[key] = result.status === "fulfilled"
          ? result.value
          : Array.isArray(previousNames) ? previousNames : [];
      }
      return namesByList;
    },
    select: unionOfLists,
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
