import { queryOptions } from "@tanstack/react-query";
import { getQueryClient, QueryKeys } from "@/modules/core";
import { AccountRelationship, FriendSearchResult } from "../types";
import { callRPC } from "@/modules/core/hive-tx";
import { isQueryableAccountName } from "../utils/account-name-query";
import { fetchFriendNames, fetchFriendRows, FriendsMode } from "./friends-requests";

const SEARCH_LIMIT = 30;
const NAMES_PAGE_SIZE = 1000;
/** A list may hold hundreds of thousands of names: the newest ones are read, not all. */
const NAMES_MAX_PAGES = 10;

/** The names to search in, read once for all the letters somebody types. */
function getFriendNamesQueryOptions(username: string, mode: FriendsMode) {
  return queryOptions({
    queryKey: QueryKeys.accounts.friendNames(username, mode),
    staleTime: 60_000,
    queryFn: async () => {
      const names: string[] = [];
      for (let page = 0; page < NAMES_MAX_PAGES; page++) {
        const start = names[names.length - 1] ?? "";
        const next = await fetchFriendNames(username, mode, start, "blog", NAMES_PAGE_SIZE);
        names.push(...next);
        if (next.length < NAMES_PAGE_SIZE) {
          return { names, isComplete: true };
        }
      }
      return { names, isComplete: false };
    },
  });
}

/** The accounts whose name begins with the text, as far as they are friends. */
async function lookupFriends(username: string, mode: FriendsMode, query: string) {
  if (!isQueryableAccountName(query)) {
    return [];
  }

  const accounts = (await callRPC("condenser_api.lookup_accounts", [
    query,
    SEARCH_LIMIT,
  ])) as string[];
  const candidates = accounts.filter((name) => name.startsWith(query));
  const relations = (await Promise.all(
    candidates.map((name) =>
      callRPC(
        "bridge.get_relationship_between_accounts",
        mode === "following" ? [username, name] : [name, username]
      )
    )
  )) as (AccountRelationship | null)[];

  return candidates.filter((_, i) => relations[i]?.follows);
}

/**
 * Search friends (following/followers) by query string
 *
 * @param username - The account whose friends to search
 * @param mode - "following" or "followers"
 * @param query - Search query string
 */
export function getSearchFriendsQueryOptions(
  username: string,
  mode: "following" | "followers",
  query: string
) {
  return queryOptions({
    queryKey: QueryKeys.accounts.searchFriends(username, mode, query),
    refetchOnMount: false,
    enabled: false, // Manual query via refetch
    queryFn: async (): Promise<FriendSearchResult[]> => {
      const text = query.trim().toLowerCase().replace(/^@/, "");
      if (!text) return [];

      const { names, isComplete } = await getQueryClient().fetchQuery(
        getFriendNamesQueryOptions(username, mode)
      );
      let found = names.filter((name) => name.includes(text)).slice(0, SEARCH_LIMIT);
      if (!isComplete && found.length < SEARCH_LIMIT) {
        const others = await lookupFriends(username, mode, text);
        found = [...new Set([...found, ...others])].slice(0, SEARCH_LIMIT);
      }

      return fetchFriendRows(found);
    },
  });
}
