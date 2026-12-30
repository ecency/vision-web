import { useActiveAccount } from "@/core/hooks";
import { NotificationFilter, NotificationViewType } from "@/enums";
import { LinearProgress } from "@/features/shared";
import { AnimatedNotificationListItemLayout } from "@/features/shared/notifications/animated-notification-list-item-layout";
import { NotificationListItem } from "@/features/shared/notifications/notification-list-item";
import { date2key } from "@/features/shared/notifications/utils";
import { getNotificationsInfiniteQueryOptions } from "@ecency/sdk";
import { useInfiniteQuery } from "@tanstack/react-query";
import i18next from "i18next";
import { useEffect, useMemo, useRef, useState } from "react";
import { getAccessToken } from "@/utils";
import { Button } from "@ui/button";

/** While the rows do not fill the panel, so many pages load by themselves. Then the reader is asked. */
const PAGES_UNASKED = 5;

interface Props {
  filter?: NotificationFilter;
  currentStatus: NotificationViewType;
  openLinksInNewTab?: boolean;
  select?: boolean;
  selectNotification: (d: string) => void;
}

export function NotificationList({
  filter,
  currentStatus,
  openLinksInNewTab,
  select,
  selectNotification
}: Props) {
  const { activeUser } = useActiveAccount();
  const accessToken = getAccessToken(activeUser?.username ?? "");
  const isQueryEnabled = Boolean(activeUser?.username && accessToken);
  const {
    data,
    isFetching,
    isError,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    isRefetchError,
    refetch
  } = useInfiniteQuery(getNotificationsInfiniteQueryOptions(activeUser?.username, accessToken, filter));

  const sentinelRef = useRef<HTMLDivElement>(null);
  const hasNextPageRef = useRef(hasNextPage);
  const isFetchingNextPageRef = useRef(isFetchingNextPage);
  const fetchNextPageRef = useRef(fetchNextPage);
  const isLoadingRef = useRef(false);
  const isFetchNextPageErrorRef = useRef(isFetchNextPageError);

  isFetchNextPageErrorRef.current = isFetchNextPageError;
  hasNextPageRef.current = hasNextPage;
  isFetchingNextPageRef.current = isFetchingNextPage;
  fetchNextPageRef.current = fetchNextPage;

  const dataFlow = useMemo(
    () => data?.pages.flat() ?? [],
    [data]
  );

  const filteredData = useMemo(() => {
    if (currentStatus === NotificationViewType.READ) {
      return dataFlow.filter((n) => n.read === 1);
    }
    if (currentStatus === NotificationViewType.UNREAD) {
      return dataFlow.filter((n) => n.read === 0);
    }
    return dataFlow;
  }, [dataFlow, currentStatus]);

  const isLoading = isQueryEnabled && isFetching;
  isLoadingRef.current = isLoading;

  // How many pages the reader has asked for, by scrolling or with the button.
  const listOf = `${activeUser?.username}/${filter ?? ""}`;
  const pageCount = data?.pages.length ?? 0;
  const [asked, setAsked] = useState({ listOf, pageCount: 0 });
  const isPaused = pageCount - (asked.listOf === listOf ? asked.pageCount : 0) >= PAGES_UNASKED;
  const askForMore = () => setAsked({ listOf, pageCount });
  const askForMoreRef = useRef(askForMore);
  askForMoreRef.current = askForMore;
  // A next page that arrives would take away the notice of a failed refresh.
  const canLookFurther = !isPaused && !isRefetchError;
  const isLooking =
    isLoading || (isQueryEnabled && hasNextPage && canLookFurther && !isFetchNextPageError);

  useEffect(() => {
    if (isQueryEnabled) {
      refetch();
    }
  }, [filter, isQueryEnabled, refetch]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    // The first report says where the end of the list is, a later one that the reader scrolled to it.
    let isFirstReport = true;
    const observer = new IntersectionObserver(
      (entries) => {
        const isScrolled = !isFirstReport;
        isFirstReport = false;
        if (
          entries[0].isIntersecting &&
          !isLoadingRef.current &&
          hasNextPageRef.current &&
          !isFetchingNextPageRef.current &&
          // After a failed next page only the Retry button asks again:
          // scrolling to that row brings this sentinel into view, and an
          // automatic refetch would hide the row while it retries (#2080).
          !isFetchNextPageErrorRef.current &&
          (isScrolled || canLookFurther)
        ) {
          if (isScrolled) askForMoreRef.current();
          fetchNextPageRef.current({ cancelRefetch: false });
        }
      },
      { rootMargin: "0px 0px 200px 0px" }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
    // Watched anew after each change: an end that stays in view is not reported again.
  }, [data, currentStatus, isLoading, canLookFurther]);

  return (
    <>
      {isLooking && filteredData.length === 0 ? <LinearProgress /> : <></>}

      <div className={`list-body${filteredData.length === 0 && !isLooking ? " empty-list" : ""}`}>
        {!isLoading && isQueryEnabled && isError && dataFlow.length === 0 ? (
          // A failed or blocked request (content blocker, offline) must not
          // leave the panel looking empty: say so and offer a retry.
          <div className="empty-text flex flex-col items-center gap-3" role="alert">
            <span>{i18next.t("notifications.load-failed")}</span>
            <Button size="sm" outline onClick={() => refetch()}>
              {i18next.t("g.retry")}
            </Button>
          </div>
        ) : (
          !isLoading &&
          filteredData.length === 0 &&
          !hasNextPage &&
          // Rows are loaded but none fits the view and the refresh failed: the
          // refresh notice below says it, "empty" would not be known to be true.
          !(isRefetchError && dataFlow.length > 0) && (
            <span className="empty-text">
              {!isQueryEnabled
                ? i18next.t("notifications.auth-required-desc")
                : i18next.t("g.empty-list")}
            </span>
          )
        )}
        {isRefetchError && dataFlow.length > 0 && !isFetching && (
          // A failed refresh (the panel reopened, a refetch) keeps the rows
          // loaded before: they may be out of date, so say so (#2087 review).
          <div className="flex items-center justify-center gap-3 py-3" role="alert">
            <span className="text-sm">{i18next.t("notifications.refresh-failed")}</span>
            <Button size="sm" outline onClick={() => refetch()}>
              {i18next.t("g.retry")}
            </Button>
          </div>
        )}
        {filteredData.map((n, i) => (
          <AnimatedNotificationListItemLayout key={n.id} index={i}>
            {n.gkf && <div className="group-title">{date2key(n.gk)}</div>}
            <NotificationListItem
              notification={n}
              isSelect={select}
              setSelectedNotifications={selectNotification}
              openLinksInNewTab={openLinksInNewTab}
            />
          </AnimatedNotificationListItemLayout>
        ))}
        {isFetchNextPageError && dataFlow.length > 0 && !isFetchingNextPage && (
          // A failed "load more" keeps the rows already shown: offer to retry
          // the next page instead of stopping silently.
          <div className="flex items-center justify-center gap-3 py-3" role="alert">
            <span className="text-sm">{i18next.t("notifications.load-more-failed")}</span>
            <Button size="sm" outline onClick={() => fetchNextPage()}>
              {i18next.t("g.retry")}
            </Button>
          </div>
        )}
        {hasNextPage && isPaused && !isLoading && !isError && (
          <div className="flex flex-col items-center gap-3 py-3">
            {filteredData.length === 0 && (
              <span className="text-sm">
                {i18next.t("notifications.none-in-latest", { n: dataFlow.length })}
              </span>
            )}
            <Button
              size="sm"
              outline
              onClick={() => {
                askForMore();
                fetchNextPage({ cancelRefetch: false });
              }}
            >
              {i18next.t("g.load-more")}
            </Button>
          </div>
        )}
        <div ref={sentinelRef} style={{ height: 1 }} />
      </div>
      {isLoading && filteredData.length > 0 && <LinearProgress />}
    </>
  );
}
