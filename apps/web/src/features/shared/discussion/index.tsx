"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getBotsQueryOptions,
  getDiscussionsQueryOptions,
  getModeratedAuthorsQueryOptions,
  getPostQueryOptions,
  SortOrder as SDKSortOrder
} from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { FormControl } from "@ui/input";
import { Button } from "@ui/button";
import { DiscussionList } from "./discussion-list";
import { DiscussionBots } from "./discussion-bots";
import { Community, Entry } from "@/entities";
import { commentSvg } from "@ui/svg";
import i18next from "i18next";
import { error, LinearProgress, LoginRequired } from "@/features/shared";
import { SortOrder } from "@/enums";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { QueryIdentifiers } from "@/core/react-query";
import { UilComment } from "@tooni/iconscout-unicons-react";
import defaults from "@/defaults";
import { setProxyBase } from "@ecency/render-helper";
setProxyBase(defaults.imageServer);

/** Stable fallback, so an empty list does not defeat the memo on every comment. */
const NO_MODERATED_AUTHORS: string[] = [];

interface Props {
  parent: Entry;
  community: Community | null;
  isRawContent: boolean;
  hideControls: boolean;
  onTopLevelCommentsChange?: (hasComments: boolean) => void;
}

function NewCommentsButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-full my-3 py-2.5 px-4 rounded-lg bg-blue-dark-sky/10 dark:bg-blue-dark-sky/20 text-blue-dark-sky hover:bg-blue-dark-sky/20 dark:hover:bg-blue-dark-sky/30 transition-colors text-sm font-medium cursor-pointer text-center"
    >
      {i18next.t(count === 1 ? "discussion.new-comment" : "discussion.new-comments", { n: count })}
    </button>
  );
}

export function Discussion({ parent, community, isRawContent, hideControls, onTopLevelCommentsChange }: Props) {
  const { activeUser } = useActiveAccount();
  const [order, setOrder] = useState(SortOrder.created);
  const { updateEntryQueryData } = EcencyEntriesCacheManagement.useUpdateEntry();
  const processedCommentsRef = useRef<Set<string>>(new Set());
  const parentIdRef = useRef(`${parent.author}/${parent.permlink}`);

  // Clear processed comments when parent changes
  const currentParentId = `${parent.author}/${parent.permlink}`;
  if (parentIdRef.current !== currentParentId) {
    processedCommentsRef.current.clear();
    parentIdRef.current = currentParentId;
  }

  const discussionsQueryOptions = getDiscussionsQueryOptions(
    parent,
    order as unknown as SDKSortOrder,
    true,
    activeUser?.username
  );

  const {
    data: allComments = [],
    isLoading: isCommentsLoading,
    isSuccess,
    isLoadingError,
    refetch
  } = useQuery(discussionsQueryOptions);
  // Accounts on Ecency's mute list or the hiveio blacklist. Fetched here, next to
  // the comments, and passed down: the thread's only observer, because a nested
  // list subscribing on its own restarted a failed load each time it mounted.
  // (The entry page's flagged-account gate also reads it, once per page.)
  // The thread waits for the first answer, a refresh of a stale cached list
  // included, so a comment by a flagged account never renders open with its
  // phishing link first. Later background refreshes do not hide the thread, and
  // if the list fails the thread shows anyway.
  const { data: moderatedAuthors = NO_MODERATED_AUTHORS, isFetching: isModerationFetching } = useQuery(
    getModeratedAuthorsQueryOptions()
  );
  const [isModerationSettled, setIsModerationSettled] = useState(!isModerationFetching);
  useEffect(() => {
    if (!isModerationFetching) {
      setIsModerationSettled(true);
    }
  }, [isModerationFetching]);
  const isLoading = isCommentsLoading || !isModerationSettled;

  // How many comments the post has by now, asked once a minute. Under a key of its own: the page
  // reads the post itself from the cache.
  const { data: latestPost, dataUpdatedAt: countedAt } = useQuery({
    ...getPostQueryOptions(parent.author, parent.permlink),
    queryKey: [QueryIdentifiers.COMMENT_COUNT, parent.author, parent.permlink],
    // Nothing is new when the thread opens.
    initialData: null,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false
  });

  // The thread has the post too, with its count at that time. The number of comments in the list is
  // no measure, it leaves out those of accounts the reader muted. The reader's own replies are on the
  // page already while they wait for a block, and only a count from after that can have them.
  const newCommentCount = useMemo(() => {
    const loaded = allComments.find(
      (x) => x.author === parent.author && x.permlink === parent.permlink
    );
    // The answer has nothing at all when the reader muted the author, now and later.
    if (!loaded) return 0;
    const waiting = allComments.filter(
      (x) => x.is_optimistic === true && !(Date.parse(`${x.created}Z`) > countedAt)
    ).length;
    const known = loaded.children + waiting;
    return Math.max(0, (latestPost?.children ?? 0) - known);
  }, [allComments, countedAt, latestPost, parent.author, parent.permlink]);

  const handleLoadNewComments = useCallback(async () => {
    // Without an answer the button stays, for another try.
    if ((await refetch()).isError) {
      error(i18next.t("discussion.load-error"));
    }
  }, [refetch]);

  const { data: botsList } = useQuery(getBotsQueryOptions());

  const topLevelComments = useMemo(
      () =>
          allComments.filter(
              (x) =>
                  x.parent_author === parent.author && x.parent_permlink === parent.permlink
          ),
      [allComments, parent]
  );

  const strCount = useMemo(() => {
    return topLevelComments.length > 1
        ? i18next.t("discussion.n-replies", { n: topLevelComments.length })
        : i18next.t("discussion.replies");
  }, [topLevelComments]);

  // A flagged account stays out of the bot popup, which shows replies in full;
  // the list renders it as a collapsed comment instead.
  const botsData = useMemo(
      () =>
          allComments?.filter(
              (entry) =>
                  botsList?.includes(entry.author) &&
                  !moderatedAuthors.includes(entry.author) &&
                  entry.children === 0
          ) ?? [],
      [allComments, botsList, moderatedAuthors]
  );

  useEffect(() => {
    // Only update cache for new comments we haven't processed yet
    const newComments = allComments.filter((comment) => {
      const id = `${comment.author}/${comment.permlink}`;
      return !processedCommentsRef.current.has(id);
    });

    if (newComments.length > 0) {
      updateEntryQueryData(newComments);
      // Track processed comments
      newComments.forEach((comment) => {
        processedCommentsRef.current.add(`${comment.author}/${comment.permlink}`);
      });
    }
  }, [allComments, updateEntryQueryData]);

  useEffect(() => {
    // Comments that could not be read are no missing comments.
    if (isSuccess) onTopLevelCommentsChange?.(topLevelComments.length > 0);
    // Intentionally omitting onTopLevelCommentsChange from deps to avoid infinite loops
    // when parent doesn't memoize the callback. We only want to trigger when count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuccess, topLevelComments.length]);

  if (isLoading) {
    return (
        <div className="discussion">
          <LinearProgress />
        </div>
    );
  }

  return (
      <>
        {!activeUser && (
            <div
                className="flex justify-between items-center bg-cover p-4 rounded-xl"
                style={{
                  backgroundImage: "url(/assets/promote-wave-bg.jpg)",
                }}
            >
              <div className="text-white flex items-center flex-wrap gap-4">
                <UilComment className="size-6" />
                <div
                    className="max-w-[300px]"
                    style={{
                      textShadow: "rgba(0,0,0,.25) 0 0 4px",
                    }}
                >
                  <div className="font-semibold">{i18next.t("discussion.join")}</div>
                  <div className="text-sm">{i18next.t("discussion.join-hint")}</div>
                </div>
              </div>
              <LoginRequired promptOnAnon>
                <Button appearance="white" icon="🔥" size="lg">
                  {i18next.t("discussion.btn-join")}
                </Button>
              </LoginRequired>
            </div>
        )}

        {topLevelComments.length === 0 && !isLoadingError && newCommentCount > 0 && (
            <NewCommentsButton count={newCommentCount} onClick={handleLoadNewComments} />
        )}

        {(topLevelComments.length > 0 || isLoadingError) && (
            <div className="discussion" id="discussion">
              <div className="discussion-header">
                <div className="count mr-4 [&>svg]:size-4">
                  {commentSvg} {strCount}
                </div>
                <DiscussionBots entries={botsData} />
                <span className="flex-spacer" />
                {!hideControls && (
                    <div className="order">
                      <span className="order-label">{i18next.t("discussion.order")}</span>
                      <FormControl
                          type="select"
                          value={order}
                          onChange={(e: any) => setOrder(e.target.value)}
                          disabled={isLoading}
                          aria-label={i18next.t("discussion.order")}
                      >
                        <option value="trending">
                          {i18next.t("discussion.order-trending")}
                        </option>
                        <option value="author_reputation">
                          {i18next.t("discussion.order-reputation")}
                        </option>
                        <option value="votes">
                          {i18next.t("discussion.order-votes")}
                        </option>
                        <option value="created">
                          {i18next.t("discussion.order-created")}
                        </option>
                      </FormControl>
                    </div>
                )}
              </div>

              {newCommentCount > 0 && (
                <NewCommentsButton count={newCommentCount} onClick={handleLoadNewComments} />
              )}

              {isLoadingError && (
                <div className="flex justify-center p-4">
                  <Button icon={<UilComment />} onClick={() => refetch()}>
                    {i18next.t("discussion.load-error")}
                  </Button>
                </div>
              )}
              {!isLoadingError && <DiscussionList
                  root={parent}
                  discussionList={allComments}
                  hideControls={hideControls}
                  parent={parent}
                  isRawContent={isRawContent}
                  community={community}
                  moderatedAuthors={moderatedAuthors}
              />}
            </div>
        )}
      </>
  );
}
