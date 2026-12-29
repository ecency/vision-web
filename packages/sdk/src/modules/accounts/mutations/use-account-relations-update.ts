import { broadcastJson, getQueryClient, QueryKeys } from "@/modules/core";
import type { AuthContext } from "@/modules/core/types";
import { useMutation } from "@tanstack/react-query";
import { getRelationshipBetweenAccountsQueryOptions, getAccountFullQueryOptions } from "../queries";
import { AccountRelationship } from "../types";
import { nextRelation, RelationChange, RelationToggle, syncMutedUsersCache } from "./relation-toggle";

/** For this long after a change of our own a node may still answer the relation before it. */
const INDEXING_LAG_MS = 15_000;

export function useAccountRelationsUpdate(
  reference: string | undefined,
  target: string | undefined,
  auth: AuthContext | undefined,
  onSuccess: (data: Partial<AccountRelationship> | undefined) => void,
  onError: (e: Error) => void
) {
  return useMutation({
    mutationKey: ["accounts", "relation", "update", reference, target],
    // One after the other, also from two buttons: some read the relation first, and each one
    // writes the whole of it.
    scope: { id: `relation-${reference}-${target}` },
    mutationFn: async (kind: RelationToggle | RelationChange) => {
      const client = getQueryClient();
      const relationsQuery = getRelationshipBetweenAccountsQueryOptions(reference!, target!);
      // Follow and mute set the whole state. The others depend on what it is now, which may
      // have changed elsewhere: without an answer nothing is sent.
      const actualRelation =
        kind === "follow" || kind === "mute"
          ? client.getQueryData(relationsQuery.queryKey)
          : await client.fetchQuery({ ...relationsQuery, staleTime: INDEXING_LAG_MS });
      const relation = nextRelation(kind, actualRelation);

      await broadcastJson(
        reference,
        "follow",
        [
          "follow",
          {
            follower: reference,
            following: target,
            what: relation.follows ? ["blog"] : relation.ignores ? ["ignore"] : [],
          },
        ],
        auth
      );

      return relation;
    },
    onError,
    onSuccess(data) {
      onSuccess(data);

      getQueryClient().setQueryData(
        QueryKeys.accounts.relations(reference!, target!),
        data
      );

      // Every one of them can change the mute state (see the mutationFn).
      if (reference && target) {
        void syncMutedUsersCache(reference, target, data.ignores === true);
      }

      // Invalidate account query to refetch follow stats (follower_count, following_count)
      // This is needed because profile pages use staleTime: Infinity for performance
      if (target) {
        getQueryClient().invalidateQueries(
          getAccountFullQueryOptions(target)
        );
      }
    },
  });
}
