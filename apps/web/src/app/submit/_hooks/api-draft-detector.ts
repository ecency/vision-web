import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import usePrevious from "react-use/lib/usePrevious";
import { PollsContext } from "./polls-manager";
import { Draft } from "@/entities";
import { getDraftsInfiniteQueryOptions, getDraftsQueryOptions, QueryKeys } from "@ecency/sdk";
import { useLocation } from "react-use";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useFetchPagesWhile } from "@/core/hooks/use-fetch-pages-while";
import { getAccessToken } from "@/utils";

export function useApiDraftDetector(
  draftId: string | undefined,
  onDraftLoaded: (draft: Draft) => void,
  onInvalidDraft: () => void
) {
  const { setActivePoll } = useContext(PollsContext);

  const { activeUser } = useActiveAccount();
  const queryClient = useQueryClient();

  const location = useLocation();
  const previousLocation = usePrevious(location);

  const draftsQueryOptions = useMemo(
    () =>
      getDraftsQueryOptions(activeUser?.username, getAccessToken(activeUser?.username ?? "")),
    [activeUser?.username]
  );
  const draftsQuery = useQuery({
    ...draftsQueryOptions,
    placeholderData: [],
    refetchOnMount: "always"
  });
  // The list as it was cached before this page asked for a fresh one. A draft that was
  // just created may be missing from the answer of a server that lags behind.
  const [cached] = useState(() => ({
    username: activeUser?.username,
    drafts: queryClient.getQueryData<Draft[]>(draftsQueryOptions.queryKey)
  }));
  const onDraftLoadedRef = useRef(onDraftLoaded);
  const onInvalidDraftRef = useRef(onInvalidDraft);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    onDraftLoadedRef.current = onDraftLoaded;
    onInvalidDraftRef.current = onInvalidDraft;
  }, [onDraftLoaded, onInvalidDraft]);

  // `placeholderData: []` only applies while the query is pending, so a failed drafts
  // request leaves `data` undefined. Everything below reads the list through this fallback.
  const drafts = useMemo(() => draftsQuery.data ?? [], [draftsQuery.data]);

  const listedDraft = useMemo(
    () => drafts.find((draft) => draft._id === draftId),
    [draftId, drafts]
  );

  const cachedDraft = useMemo(() => {
    // The pages of the drafts dialog
    const infiniteQueryKey = QueryKeys.posts.draftsInfinite(activeUser?.username, 10);
    const infiniteQueryData = queryClient.getQueryData<{
      pages: Array<{ data: Draft[] }>;
    }>(infiniteQueryKey);

    if (infiniteQueryData?.pages) {
      for (const page of infiniteQueryData.pages) {
        const draft = page.data?.find((d) => d._id === draftId);
        if (draft) {
          return draft;
        }
      }
    }

    return cached.username === activeUser?.username
      ? cached.drafts?.find((draft) => draft._id === draftId)
      : undefined;
  }, [draftId, cached, activeUser?.username, queryClient]);

  // Only a settled list that a request actually returned says anything about a draft that is
  // not on it. A pending, refetching or failed query does not, and neither does a disabled
  // one: query-core reports `placeholderData` as status "success", so a signed-out or
  // token-less editor looks identical to a loaded empty list unless `isPlaceholderData` is
  // checked too.
  const isListRead =
    draftsQuery.isSuccess && !draftsQuery.isPlaceholderData && !draftsQuery.isFetching;

  // The list holds only the drafts changed last. The others are on the pages.
  const isOnPages = isListRead && !!draftId && !listedDraft;
  const pagesQuery = useInfiniteQuery({
    ...getDraftsInfiniteQueryOptions(
      activeUser?.username,
      getAccessToken(activeUser?.username ?? ""),
      100
    ),
    enabled: isOnPages,
    // Pages that a search in the drafts has left are as old as the list may be.
    staleTime: 0,
    refetchOnMount: "always"
  });
  const pagedDraft = useMemo(
    () => pagesQuery.data?.pages.flatMap((page) => page.data).find((draft) => draft._id === draftId),
    [draftId, pagesQuery.data]
  );
  const goesOn = useFetchPagesWhile(pagesQuery, isOnPages && !pagedDraft);
  const existingDraft = listedDraft ?? pagedDraft ?? cachedDraft;

  useEffect(() => {
    hasLoadedRef.current = false;
  }, [draftId]);

  const { isFetching } = draftsQuery;
  // Deleting another draft cancels what is on its way, which is no answer.
  const isCancelled =
    isOnPages && !pagesQuery.isFetchedAfterMount && pagesQuery.fetchStatus === "idle";
  const { refetch: refetchPages } = pagesQuery;
  useEffect(() => {
    if (isCancelled) {
      refetchPages();
    }
  }, [isCancelled, refetchPages]);

  const isAsking =
    isFetching || (isOnPages && (pagesQuery.isFetching || goesOn || isCancelled));
  useEffect(() => {
    // A cached copy may be older than the draft on the server (edited on another device),
    // and once loaded it would be autosaved over it. So the server is always asked first;
    // the cached copy is for a request that failed or an answer that lacks the draft.
    if (existingDraft && !isAsking && !hasLoadedRef.current) {
      onDraftLoadedRef.current(existingDraft);
      setActivePoll(existingDraft.meta?.poll);
      hasLoadedRef.current = true;
    }
  }, [existingDraft, isAsking, setActivePoll]);

  useEffect(() => {
    // Only check for invalid draft if we haven't already loaded it successfully.
    // This prevents stale cache updates (from concurrent auto-save responses or
    // server refetch with replication lag) from incorrectly triggering "no draft found".
    if (hasLoadedRef.current) return;
    // Only the list and all pages without the draft prove that it is gone. Rejecting it in
    // any other state would discard the user's work.
    if (!isListRead || !pagesQuery.isSuccess || pagesQuery.isFetching || pagesQuery.hasNextPage) {
      return;
    }
    if (draftId && !existingDraft) {
      onInvalidDraftRef.current();
    }
  }, [
    draftId,
    isListRead,
    pagesQuery.isSuccess,
    pagesQuery.isFetching,
    pagesQuery.hasNextPage,
    existingDraft
  ]);

  useEffect(() => {
    // location change. only occurs once a draft picked on drafts dialog. The first
    // render has no previous location and is not one. Which draft is loaded follows
    // `draftId` alone: a refreshed list must not load the same draft again over
    // what was typed since.
    if (previousLocation && location.pathname !== previousLocation.pathname) {
      queryClient.invalidateQueries({
        queryKey: draftsQueryOptions.queryKey
      });
    }
  }, [
    location.pathname,
    previousLocation,
    queryClient,
    draftsQueryOptions.queryKey
  ]);

  // Surfaced so a caller that blocks editing until the draft arrives has a way
  // out when it never will, rather than showing a loader forever.
  return {
    isLoading: isAsking,
    isError:
      !!draftId &&
      !existingDraft &&
      ((draftsQuery.isError && !isFetching) ||
        (isListRead && pagesQuery.isError && !pagesQuery.isFetching)),
    retry: () => {
      if (draftsQuery.isError) {
        draftsQuery.refetch();
      } else if (pagesQuery.isFetchNextPageError) {
        pagesQuery.fetchNextPage();
      } else {
        pagesQuery.refetch();
      }
    }
  };
}
