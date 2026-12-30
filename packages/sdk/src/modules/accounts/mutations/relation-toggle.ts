import { getQueryClient, QueryKeys } from "@/modules/core";
import { AccountRelationship } from "../types";

export type RelationToggle = "toggle-ignore" | "toggle-follow";

/** What a button says, which holds also when the relation was changed elsewhere since. */
export type RelationChange = "follow" | "unfollow" | "mute" | "unmute";

/**
 * The relation after a change. Hive keeps one follow state per pair (blog,
 * ignore or none), so following someone who is muted also unmutes them, and
 * muting someone also unfollows them. Taking one of the two back leaves the
 * other one as it is.
 */
export function nextRelation(
  kind: RelationToggle | RelationChange,
  actual: Partial<AccountRelationship> | undefined
): Partial<AccountRelationship> {
  let change = kind;
  if (change === "toggle-follow") change = actual?.follows ? "unfollow" : "follow";
  if (change === "toggle-ignore") change = actual?.ignores ? "unmute" : "mute";

  return {
    ...actual,
    ignores: change === "mute" || (change === "unfollow" && actual?.ignores === true),
    follows: change === "follow" || (change === "unmute" && actual?.follows === true),
  };
}

/**
 * Applies a mute change to the viewer's cached mute list. Lists hide muted
 * authors straight from this cache, so it has to follow the toggle rather than
 * wait to go stale: otherwise an unmuted author stays hidden until a reload.
 *
 * A fetch of the list still in flight started before the toggle and would land
 * the old list on top of this change, so it is cancelled first. When there was
 * no list yet to patch (that cancelled fetch was its first), any screen showing
 * it fetches it again, and the toggle is applied on top of the result too: a
 * node that has not indexed the new operation yet still returns the old list.
 * A list nobody has fetched is left alone; its first fetch is current.
 */
export async function syncMutedUsersCache(
  reference: string,
  target: string,
  ignores: boolean
): Promise<void> {
  const client = getQueryClient();
  const queryKey = QueryKeys.accounts.mutedUsers(reference);

  await client.cancelQueries({ queryKey, exact: true });

  if (client.getQueryData<string[]>(queryKey) === undefined) {
    await client.invalidateQueries({ queryKey, exact: true });
  }

  client.setQueryData<string[]>(queryKey, (list) => {
    if (!list) return list;
    const rest = list.filter((name) => name !== target);
    return ignores ? [...rest, target] : rest;
  });
}
