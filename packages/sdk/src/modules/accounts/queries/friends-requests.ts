import { callRPC } from "@/modules/core/hive-tx";
import { Follow, Profile } from "../types";

export type FriendsMode = "following" | "followers";

/** One page of the names an account follows or is followed by. No `start` is the newest one. */
export async function fetchFriendNames(
  username: string,
  mode: FriendsMode,
  start: string,
  followType: string,
  limit: number
): Promise<string[]> {
  const method = mode === "following" ? "get_following" : "get_followers";
  const response = (await callRPC(`condenser_api.${method}`, [
    username,
    start === "" ? null : start,
    followType,
    limit,
  ])) as Follow[];

  return response.map((e) => (mode === "following" ? e.following : e.follower));
}

/**
 * The names with what their profiles add. The profiles may come in another order, or without
 * one of the accounts: every name keeps its row, as the names are what a list is paged by.
 */
export async function fetchFriendRows(names: string[]) {
  if (names.length === 0) {
    return [];
  }

  const profiles = (await callRPC("bridge.get_profiles", {
    accounts: names,
    observer: undefined,
  })) as Profile[] | null;
  const byName = new Map(profiles?.map((profile) => [profile.name, profile]));

  return names.map((name) => {
    const profile = byName.get(name);
    return {
      name,
      full_name: profile?.metadata?.profile?.name || "",
      reputation: profile?.reputation ?? 0,
      active: profile?.active ?? "", // Return raw timestamp
    };
  });
}
