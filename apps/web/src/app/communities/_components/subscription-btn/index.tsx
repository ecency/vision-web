"use client";

import { useActiveAccount } from "@/core/hooks/use-active-account";

import { Community } from "@/entities";
import { LoginRequired } from "@/features/shared";
import {
  useSubscribeCommunityMutation,
  useUnsubscribeCommunityMutation
} from "@/api/sdk-mutations";
import {
  AccountSubscription,
  getAccountSubscriptionsQueryOptions,
  normalizeAccountSubscriptions
} from "@ecency/sdk";
import { QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, ButtonProps } from "@ui/button";
import { Spinner } from "@ui/spinner";
import i18next from "i18next";
import { useMemo, useState } from "react";

interface Change {
  row: AccountSubscription;
  isJoined: boolean;
  until: number;
}

/** A node may answer with the list from before a change for as long as this. */
const SETTLE_MS = 15_000;
/** What was changed here, by list: each button puts the changes of all of them back. */
const recentChanges = new WeakMap<QueryClient, Map<string, Map<string, Change>>>();

function changesOf(queryClient: QueryClient, username: string) {
  const byUser = recentChanges.get(queryClient) ?? new Map<string, Map<string, Change>>();
  recentChanges.set(queryClient, byUser);
  const changes = byUser.get(username) ?? new Map<string, Change>();
  byUser.set(username, changes);
  return changes;
}

interface Props {
  community: Community;
  buttonProps?: ButtonProps;
}

export function SubscriptionBtn({ buttonProps, community }: Props) {
  const { activeUser } = useActiveAccount();
  const [hover, setHover] = useState(false);
  const [isSettling, setIsSettling] = useState(false);
  // What was done here goes when there is no list to put it into. Only for who did it, and where.
  const [joinedHere, setJoinedHere] = useState("");
  const place = `${activeUser?.username}/${community.name}`;
  const queryClient = useQueryClient();

  const subscriptionsQueryOptions = getAccountSubscriptionsQueryOptions(activeUser?.username);
  const { data: subscriptions } = useQuery(subscriptionsQueryOptions);
  const subscribeMutation = useSubscribeCommunityMutation();
  const unsubscribeMutation = useUnsubscribeCommunityMutation();
  const isPending = subscribeMutation.isPending || unsubscribeMutation.isPending || isSettling;

  // The query normalises its rows, but the cache is shared and can hold what
  // another writer put there, so read it through the same normaliser.
  const subscribed = useMemo(
    () =>
      subscriptions === undefined
        ? joinedHere === place
        : normalizeAccountSubscriptions(subscriptions).some((x) => x[0] === community.name),
    [subscriptions, community, joinedHere, place]
  );

  const performAction = async (
    mutation: typeof subscribeMutation | typeof unsubscribeMutation
  ) => {
    const { queryKey } = subscriptionsQueryOptions;
    const isJoining = mutation === subscribeMutation;
    const previousData = queryClient.getQueryData<unknown>(queryKey);
    const row: AccountSubscription = normalizeAccountSubscriptions(previousData).find(
      (x) => x[0] === community.name
    ) ?? [community.name, community.title, "guest", ""];

    // Only what was changed here changes: the list may arrive, or another button may
    // change it, while this one is on its way. A list that is not there yet stays
    // so, or it would look as if this were the only community.
    const changes = changesOf(queryClient, activeUser?.username ?? "");
    const setJoined = (isJoined: boolean) => {
      changes.set(community.name, { row, isJoined, until: Date.now() + SETTLE_MS });
      setJoinedHere(isJoined ? place : "");
      queryClient.setQueryData<unknown>(queryKey, (current: unknown) => {
        if (current === undefined) return undefined;
        let rows = normalizeAccountSubscriptions(current);
        for (const [name, change] of changes) {
          if (change.until < Date.now()) {
            changes.delete(name);
          } else if (!change.isJoined) {
            rows = rows.filter((x) => x[0] !== name);
          } else if (!rows.some((x) => x[0] === name)) {
            rows = [...rows, change.row];
          }
        }
        return rows;
      });
    };

    // Optimistic update
    setJoined(isJoining);

    try {
      setIsSettling(true);
      await mutation.mutateAsync({ community: community.name });
      // SDK's invalidateQueries fires in onSuccess, triggering a refetch that may
      // return stale data (blockchain hasn't confirmed yet). Cancel it and re-apply
      // the optimistic data to prevent the stale refetch from overwriting the UI.
      if (queryClient.getQueryData(queryKey) === undefined) {
        // The first load still runs: it may have been asked before the change.
        await queryClient.fetchQuery(subscriptionsQueryOptions).catch(() => undefined);
      }
      await queryClient.cancelQueries({ queryKey });
      setJoined(isJoining);
    } catch {
      // Rollback on error
      setJoined(!isJoining);
    } finally {
      setIsSettling(false);
    }
  };

  return (
    <>
      {subscribed && (
        <Button
          icon={isPending && <Spinner className="size-3.5" />}
          disabled={isPending}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          onClick={() => performAction(unsubscribeMutation)}
          outline={true}
          appearance={hover ? "danger" : "primary"}
          {...buttonProps}
        >
          {hover ? i18next.t("community.unsubscribe") : i18next.t("community.subscribed")}
        </Button>
      )}
      {!subscribed && (
        <LoginRequired>
          <Button
            icon={isPending && <Spinner className="size-3.5" />}
            disabled={isPending}
            onClick={() => performAction(subscribeMutation)}
            {...buttonProps}
          >
            {i18next.t("community.subscribe")}
          </Button>
        </LoginRequired>
      )}
    </>
  );
}
