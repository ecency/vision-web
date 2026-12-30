import { useMemo, useState } from "react";
import clsx from "clsx";
import "./_index.scss";
import {
  FriendsRow,
  getFriendsInfiniteQueryOptions,
  getSearchFriendsQueryOptions
} from "@ecency/sdk";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Account } from "@/entities";
import { Button } from "@ui/button";
import i18next from "i18next";
import { FormControl, InputGroup } from "@ui/input";
import { Spinner } from "@ui/spinner";
import { LinearProgress } from "@/features/shared";
import dayjs from "@/utils/dayjs";
import { FilterFriendsType } from "@/enums";
import { FilterFriends } from "./filter-friends";
import { useDebounce } from "react-use";
import { FriendListItem } from "@/app/(dynamicPages)/profile/[username]/_components/friends/friend-list-item";
import type { Friend } from "./types";

const loadLimit = 30;

interface Props {
  account: Account;
  mode: "following" | "followers";
  /**
   * "modal" (default) keeps the fixed-height scroll box used inside the
   * followers/following dialogs. "page" lets the list flow naturally inside a
   * profile section.
   */
  variant?: "modal" | "page";
}

export const FriendsList = ({ account, mode, variant = "modal" }: Props) => {
  const [query, setQuery] = useState("");
  const [type, setType] = useState<FilterFriendsType>();

  const {
    data,
    isFetching: isFriendsFetching,
    isLoadingError: isFriendsError,
    refetch: refetchFriends,
    fetchNextPage,
    isFetchNextPageError,
    hasNextPage
  } = useInfiniteQuery(
    getFriendsInfiniteQueryOptions(account.name, mode, {
      limit: loadLimit
    })
  );
  const {
    data: searchData,
    isFetching: isSearchFetching,
    isLoadingError: isSearchError,
    refetch: fetchSearchResults
  } = useQuery(
    getSearchFriendsQueryOptions(account.name, mode, query)
  );

  const isFetching = useMemo(
    () => isFriendsFetching || isSearchFetching,
    [isFriendsFetching, isSearchFetching]
  );
  const isError = query ? isSearchError : isFriendsError;
  // What was typed is searched for a moment later, until then nothing is known about it.
  const isAnswered = query ? !!searchData : !!data;

  const dataFlow = useMemo((): Friend[] => {
    const rawItems = query
      ? searchData ?? []
      : data?.pages?.flat() ?? [];

    const filtered = rawItems.filter((item: FriendsRow) => {
      if (!type || type === FilterFriendsType.All) return true;

      const lastSeenTime = dayjs(item.active).toDate();
      const timeDifference = new Date().getTime() - lastSeenTime.getTime();
      const daysDifference = Math.ceil(timeDifference / (1000 * 3600 * 24));

      return (
        (type === FilterFriendsType.Recently && daysDifference <= 7) ||
        (type === FilterFriendsType.ThisMonth &&
          daysDifference > 7 &&
          daysDifference <= 30) ||
        (type === FilterFriendsType.ThisYear &&
          daysDifference > 30 &&
          daysDifference < 365) ||
        (type === FilterFriendsType.OneYear &&
          daysDifference >= 365 &&
          daysDifference < 730) ||
        (type === FilterFriendsType.MoreThanOneYear && daysDifference >= 730)
      );
    });

    return filtered.map((item: FriendsRow) => ({
      name: item.name,
      reputation: item.reputation,
      lastSeen: item.active ? dayjs(item.active).fromNow() : ""
    }));
  }, [data?.pages, query, searchData, type]);


  useDebounce(
    () => {
      if (query) {
        fetchSearchResults();
      }
    },
    2000,
    [query, fetchSearchResults]
  );

  return (
    <div className={clsx("friends-content", variant === "page" && "is-page")}>
      <div>
        <FilterFriends updateFilterType={(v) => setType(v)} />
      </div>

      {isFetching && dataFlow.length === 0 && <LinearProgress />}

      <div className="friends-list">
        <div className="friend-search-box">
          <InputGroup prepend={isFetching ? <Spinner className="size-3.5" /> : "@"}>
            <FormControl
              type="text"
              value={query}
              placeholder={i18next.t("friends.search-placeholder")}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.keyCode === 13) {
                  fetchSearchResults();
                }
              }}
            />
          </InputGroup>
        </div>

        <div className="list-body">
          {!isFetching && isError && (
            <div className="flex flex-col items-start gap-2">
              <span className="text-red">{i18next.t("g.server-error")}</span>
              <Button
                size="sm"
                appearance="gray"
                onClick={() => (query ? fetchSearchResults() : refetchFriends())}
              >
                {i18next.t("g.retry")}
              </Button>
            </div>
          )}
          {!isFetching && isAnswered && dataFlow?.length === 0 && (
            <div className="empty-list"> {i18next.t("g.empty-list")}</div>
          )}

          {dataFlow?.map((item, i) => (
            <div
              key={item.name}
              className="animate-fade-in-up"
              style={{ animationDelay: `${Math.min(i, 5) * 50}ms` }}
            >
              <FriendListItem item={item} />
            </div>
          ))}
        </div>
      </div>

      {isFetching && dataFlow.length > 0 && <LinearProgress />}

      {/* Also when the filter leaves out every row that is loaded: the next ones may match. */}
      {!query && hasNextPage && (
        <div className="load-more">
          {isFetchNextPageError && !isFetching && (
            <div className="text-red mb-2">{i18next.t("g.server-error")}</div>
          )}
          <Button disabled={isFetching} onClick={() => fetchNextPage()}>
            {i18next.t("g.load-more")}
          </Button>
        </div>
      )}
    </div>
  );
};
