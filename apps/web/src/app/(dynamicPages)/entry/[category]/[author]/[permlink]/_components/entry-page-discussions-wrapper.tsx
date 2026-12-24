"use client";

import { useEffect, useState } from "react";
import { Entry } from "@/entities";
import { EntryPageDiscussions } from "./entry-page-discussions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getDiscussionsQueryOptions,
  getModeratedAuthorsQueryOptions,
  SortOrder
} from "@ecency/sdk";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import i18next from "i18next";
import { Button } from "@/features/ui";
import { UilComment } from "@tooni/iconscout-unicons-react";

interface Props {
  entry: Entry;
  category: string;
}

function DiscussionsLoader({ entry, category }: Props) {
  const { username: activeUsername } = useActiveAccount();

  const { isLoading, isLoadingError, refetch } = useQuery(getDiscussionsQueryOptions(entry, SortOrder.created, true, activeUsername ?? undefined));
  // The thread waits for this list before showing comments; start it now so
  // that wait overlaps this one instead of following it. The post's own
  // flagged-account gate usually started it already: while that request is in
  // flight or its answer fresh, this joins it (after a failure it asks again).
  // In an effect, so it only ever runs in the browser.
  const queryClient = useQueryClient();
  useEffect(() => {
    queryClient.prefetchQuery(getModeratedAuthorsQueryOptions());
  }, [queryClient]);

  if (isLoading) {
    return <DiscussionsSkeleton />;
  }

  // A later load that fails leaves the thread, and the replies being written in it.
  if (isLoadingError) {
    return (
      <div className="reading-surface border border-[--border-color] rounded-xl p-4 my-4 flex justify-center">
        <Button icon={<UilComment />} onClick={() => refetch()}>
          {i18next.t("discussion.load-error", { defaultValue: "Failed to load comments. Tap to retry" })}
        </Button>
      </div>
    );
  }

  return <EntryPageDiscussions entry={entry} category={category} />;
}

function DiscussionsSkeleton() {
  return (
    <div className="reading-surface border border-[--border-color] rounded-xl p-2 md:p-3">
      <div className="w-full rounded-lg animate-pulse h-[80px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey mb-4" />
      <div className="w-full rounded-lg animate-pulse h-[120px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey mb-4" />
      <div className="w-full rounded-lg animate-pulse h-[120px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey" />
    </div>
  );
}

export function EntryPageDiscussionsWrapper({ entry, category }: Props) {
  const { activeUser } = useActiveAccount();
  const [showDiscussions, setShowDiscussions] = useState(false);

  const commentCount = entry.children;

  // Auto-load for logged-in users, manual load for anonymous
  if (!activeUser && !showDiscussions) {
    return commentCount > 0 ? (
      <div className="reading-surface border border-[--border-color] rounded-xl p-4 my-4 flex justify-center">
        <Button
          icon={<UilComment />}
          onClick={() => setShowDiscussions(true)}
        >
          {i18next.t("discussion.reveal-comments", { n: commentCount, defaultValue: "Show {{n}} comments" })}
        </Button>
      </div>
    ) : null;
  }

  return <DiscussionsLoader entry={entry} category={category} />;
}
