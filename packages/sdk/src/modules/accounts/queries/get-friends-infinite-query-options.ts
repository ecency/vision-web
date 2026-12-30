import { InfiniteData, infiniteQueryOptions } from "@tanstack/react-query";
import { QueryKeys } from "@/modules/core";
import { FriendsRow } from "../types";
import { fetchFriendNames, fetchFriendRows } from "./friends-requests";

export interface FriendsPageParam {
  startFollowing: string;
}

type FriendsPage = FriendsRow[];

/**
 * Get list of friends (following/followers) with profile information
 *
 * @param following - The account whose friends to get
 * @param mode - "following" or "followers"
 * @param followType - Type of follow relationship (default: "blog")
 * @param limit - Number of results per page (default: 100)
 * @param enabled - Whether query is enabled (default: true)
 */
export function getFriendsInfiniteQueryOptions(
  following: string,
  mode: "following" | "followers",
  options?: {
    followType?: string;
    limit?: number;
    enabled?: boolean;
  }
) {
  const { followType = "blog", limit = 100, enabled = true } = options ?? {};

  return infiniteQueryOptions<
    FriendsPage,
    Error,
    InfiniteData<FriendsPage, FriendsPageParam>,
    (string | number)[],
    FriendsPageParam
  >({
    queryKey: QueryKeys.accounts.friends(following, mode, followType, limit),
    initialPageParam: { startFollowing: "" } as FriendsPageParam,
    enabled,
    refetchOnMount: true,

    queryFn: async ({ pageParam }: { pageParam: FriendsPageParam }) => {
      const { startFollowing } = pageParam;

      const names = await fetchFriendNames(following, mode, startFollowing, followType, limit);
      const rows = await fetchFriendRows(names);

      return rows.map(({ name, reputation, active }) => ({ name, reputation, active }));
    },

    getNextPageParam: (lastPage: FriendsPage): FriendsPageParam | undefined =>
      lastPage && lastPage.length === limit
        ? { startFollowing: lastPage[lastPage.length - 1].name }
        : undefined,
  });
}
