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
import { useState } from "react";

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

/**
 * The list with what was changed here a moment ago. An answer from before the end of that time may
 * lack it, for as long as the list is not read again.
 */
function withChanges(list: unknown, readAt: number, changes: Map<string, Change>) {
  let rows = normalizeAccountSubscriptions(list);
  for (const [name, change] of changes) {
    if (change.until < readAt) {
      // The list knows better by now, and for good.
      changes.delete(name);
      continue;
    }
    if (!change.isJoined) {
      rows = rows.filter((x) => x[0] !== name);
    } else if (!rows.some((x) => x[0] === name)) {
      rows = [...rows, change.row];
    }
  }
  return rows;
}

interface Props {
  community: Community;
  buttonProps?: ButtonProps;
}

export function SubscriptionBtn({ buttonProps, community }: Props) {
  const { activeUser } = useActiveAccount();
  const [hover, setHover] = useState(false);
  const [isSettling, setIsSettling] = useState(false);
  const queryClient = useQueryClient();

  const subscriptionsQueryOptions = getAccountSubscriptionsQueryOptions(activeUser?.username);
  const { data: subscriptions, dataUpdatedAt } = useQuery(subscriptionsQueryOptions);
  const changes = changesOf(queryClient, activeUser?.username ?? "");
  const subscribeMutation = useSubscribeCommunityMutation();
  const unsubscribeMutation = useUnsubscribeCommunityMutation();
  const isPending = subscribeMutation.isPending || unsubscribeMutation.isPending || isSettling;

  // The query normalises its rows, but the cache is shared and can hold what
  // another writer put there, so read it through the same normaliser.
  // Without a list only what was done here is known.
  const subscribed =
    subscriptions === undefined
      ? !!changes.get(community.name)?.isJoined
      : withChanges(subscriptions, dataUpdatedAt, changes).some((x) => x[0] === community.name);

  const performAction = async (
    mutation: typeof subscribeMutation | typeof unsubscribeMutation
  ) => {
    const { queryKey } = subscriptionsQueryOptions;
    const isJoining = mutation === subscribeMutation;
    const previousData = queryClient.getQueryData<unknown>(queryKey);
    const row: AccountSubscription = normalizeAccountSubscriptions(previousData).find(
      (x) => x[0] === community.name
    ) ?? [community.name, community.title, "guest", ""];

    const lastChange = changes.get(community.name);

    // Only what was changed here changes: the list may arrive, or another button may
    // change it, while this one is on its way. A list that is not there yet stays
    // so, or it would look as if this were the only community.
    const setJoined = (isJoined: boolean) => {
      changes.set(community.name, { row, isJoined, until: Date.now() + SETTLE_MS });
      const readAt = queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0;
      queryClient.setQueryData<unknown>(queryKey, (current: unknown) =>
        current === undefined ? undefined : withChanges(current, readAt, changes)
      );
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
      // The SDK reads the list again after a block, and a node that is behind answers without the
      // change. The button knows better then, but all others show the list as it is.
      const change = changes.get(community.name);
      setTimeout(() => {
        const list = queryClient.getQueryData<unknown>(queryKey);
        if (list === undefined || changes.get(community.name) !== change) return;
        const isInList = normalizeAccountSubscriptions(list).some((x) => x[0] === community.name);
        if (isInList !== isJoining) void queryClient.refetchQueries({ queryKey });
      }, SETTLE_MS);
    } catch {
      // Rollback on error. The next list counts: without an answer in time the chain may have it.
      setJoined(!isJoining);
      if (lastChange) {
        changes.set(community.name, lastChange);
      } else {
        changes.delete(community.name);
      }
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
