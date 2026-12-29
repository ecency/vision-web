import React, { useEffect, useMemo, useRef, useState } from "react";
import { LinearProgress } from "@/features/shared";
import { FormControl } from "@ui/input";
import { ListLoadError } from "@/features/shared/list-load-error";
import { ScheduledListItem } from "@/features/shared/schedules/scheduled-list-item";
import { getSchedulesInfiniteQueryOptions } from "@ecency/sdk";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { keepRowsOf, rowsPerPage, useFetchPagesWhile } from "@/core/hooks/use-fetch-pages-while";
import i18next from "i18next";
import { useMount } from "react-use";
import { getAccessToken } from "@/utils";
import { Button } from "@ui/button";

interface Props {
  onHide: () => void;
}

export function SchedulesList({}: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { activeUser } = useActiveAccount();

  const [searchQuery, setSearchQuery] = useState("");

  const schedules = useInfiniteQuery({
    ...getSchedulesInfiniteQueryOptions(
      activeUser?.username,
      getAccessToken(activeUser?.username ?? ""),
      rowsPerPage(searchQuery)
    ),
    placeholderData: keepRowsOf(activeUser?.username)
  });
  const { data, isPending, isLoadingError, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } =
    schedules;

  const allSchedules = useMemo(
    () => data?.pages.flatMap((page) => page.data) ?? [],
    [data]
  );

  const items = useMemo(
    () =>
      allSchedules
        .filter((x) => x.title.toLowerCase().indexOf(searchQuery.toLowerCase()) !== -1)
        .sort((a, b) =>
          new Date(b.schedule).getTime() > new Date(a.schedule).getTime() ? 1 : -1
        ),
    [allSchedules, searchQuery]
  );

  const isSearching = useFetchPagesWhile(schedules, !!searchQuery && items.length === 0);

  useMount(() => {
    refetch();
  });

  useEffect(() => {
    if (allSchedules && allSchedules.length > 0) {
      inputRef?.current?.focus();
    }
  }, [allSchedules]);

  if (isPending) {
    return <LinearProgress />;
  }

  if (isLoadingError && !searchQuery) {
    return <ListLoadError onRetry={refetch} />;
  }

  if (allSchedules.length === 0 && !searchQuery) {
    return <div className="schedules-list">{i18next.t("g.empty-list")}</div>;
  }

  return (
    <div className="dialog-content">
      <div className="dialog-filter">
        <FormControl
          ref={inputRef}
          type="text"
          placeholder={i18next.t("drafts.filter")}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      {isSearching && <LinearProgress />}
      {isLoadingError && <ListLoadError onRetry={refetch} />}
      {items.length === 0 && !hasNextPage && !isSearching && !isLoadingError && (
        <span className="text-gray-600">{i18next.t("g.no-matches")}</span>
      )}

      {items.length > 0 && (
        <div className="schedules-list">
          <div className="schedules-list-body flex flex-col gap-3 my-4">
            {items.map((item) => (
              <ScheduledListItem key={item._id} post={item} />
            ))}
          </div>
        </div>
      )}
      {hasNextPage && (
        <div className="flex justify-center my-4">
          <Button
            onClick={() => fetchNextPage()}
            disabled={isFetchingNextPage}
            isLoading={isFetchingNextPage}
          >
            {isFetchingNextPage ? i18next.t("g.loading") : i18next.t("g.load-more")}
          </Button>
        </div>
      )}
    </div>
  );
}
