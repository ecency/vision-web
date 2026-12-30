import { broadcastJson, getQueryClient, QueryKeys } from "@/modules/core";
import type { AuthContext } from "@/modules/core/types";
import { useMutation } from "@tanstack/react-query";
import { getRelationshipBetweenAccountsQueryOptions, getAccountFullQueryOptions } from "../queries";
import { AccountRelationship } from "../types";
import {
  nextRelation,
  RelationChange,
  RelationToggle,
  syncMutedUsersCache
} from "./relation-toggle";

/** For this long after a change of our own a node may still answer the relation before it. */
const INDEXING_LAG_MS = 15_000;

/**
 * For this long a change waits for the one before it. Not for ever: a signature that was
 * handed to another app or tab may never be answered. When it is approved after all, later
 * than the change that came after it, the chain takes it last and holds it, and so does the
 * page.
 */
const TURN_MS = 15_000;

const turns = new Map<string, Promise<void>>();

/** Runs the changes of one relation one after the other, also those of two buttons. */
function inTurn<T>(id: string, change: () => Promise<T>): Promise<T> {
  const before = turns.get(id) ?? Promise.resolve();
  const result = before.then(change);
  const turn = before
    .then(
      () =>
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, TURN_MS);
          const end = () => {
            clearTimeout(timer);
            resolve();
          };
          result.then(end, end);
        })
    )
    .then(() => {
      if (turns.get(id) === turn) {
        turns.delete(id);
      }
    });
  turns.set(id, turn);
  return result;
}

export function useAccountRelationsUpdate(
  reference: string | undefined,
  target: string | undefined,
  auth: AuthContext | undefined,
  onSuccess: (data: Partial<AccountRelationship> | undefined) => void,
  onError: (e: Error) => void
) {
  return useMutation({
    mutationKey: ["accounts", "relation", "update", reference, target],
    // Some read the relation first, and each one writes the whole of it.
    mutationFn: (kind: RelationToggle | RelationChange) =>
      inTurn(`${reference}/${target}`, async () => {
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
              what: relation.follows ? ["blog"] : relation.ignores ? ["ignore"] : []
            }
          ],
          auth
        );

        // The next one starts from this.
        client.setQueryData<Partial<AccountRelationship>>(
          QueryKeys.accounts.relations(reference!, target!),
          relation
        );
        return relation;
      }),
    onError,
    onSuccess(data) {
      onSuccess(data);

      // Every one of them can change the mute state (see the mutationFn).
      if (reference && target) {
        void syncMutedUsersCache(reference, target, data.ignores === true);
      }

      // Invalidate account query to refetch follow stats (follower_count, following_count)
      // This is needed because profile pages use staleTime: Infinity for performance
      if (target) {
        getQueryClient().invalidateQueries(getAccountFullQueryOptions(target));
      }
    }
  });
}
