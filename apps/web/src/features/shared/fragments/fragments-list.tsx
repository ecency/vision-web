import { useActiveAccount } from "@/core/hooks/use-active-account";
import { keepRowsOf, rowsPerPage, useFetchPagesWhile } from "@/core/hooks/use-fetch-pages-while";
import { LinearProgress } from "@/features/shared";
import { ListLoadError } from "@/features/shared/list-load-error";
import { Fragment, getFragmentsInfiniteQueryOptions } from "@ecency/sdk";
import { useInfiniteQuery } from "@tanstack/react-query";
import { UilMinusCircle } from "@tooni/iconscout-unicons-react";
import { Button } from "@ui/button";
import { FormControl } from "@ui/input";
import i18next from "i18next";
import { useEffect, useMemo, useRef, useState } from "react";
import { FragmentsListItem } from "./fragments-list-item";
import { getAccessToken } from "@/utils";

interface Props {
  onPick?: (body: string) => void;
  onEdit: (item: Fragment) => void;
  onAdd: () => void;
}

export function Fragments({ onPick, onAdd, onEdit }: Props) {
  const innerRef = useRef<HTMLInputElement | null>(null);

  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;
  const accessToken = username ? getAccessToken(username) : undefined;

  const [searchQuery, setSearchQuery] = useState("");

  const fragments = useInfiniteQuery({
    ...getFragmentsInfiniteQueryOptions(username, accessToken, rowsPerPage(searchQuery)),
    placeholderData: keepRowsOf(username),
    // Off for the whole app: snippets of another device or tab would never show.
    refetchOnMount: "always"
  });
  const { data, isPending, isLoadingError, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } =
    fragments;

  const allFragments = useMemo(
    () => data?.pages.flatMap((page) => page.data) ?? [],
    [data]
  );

  const items = useMemo(
    () =>
      allFragments
        .filter((x) => (x.title ?? "").toLowerCase().includes(searchQuery.toLowerCase()))
        .sort((a, b) => (new Date(b.created).getTime() > new Date(a.created).getTime() ? 1 : -1)),
    [allFragments, searchQuery]
  );

  const isSearching = useFetchPagesWhile(fragments, !!searchQuery && items.length === 0);

  useEffect(() => {
    if (items && items.length > 0) {
      innerRef.current && innerRef.current.focus();
    }
  }, [items]);

  return (
    <div>
      <div className="flex gap-4">
        <FormControl
          ref={innerRef}
          type="text"
          placeholder={i18next.t("fragments.filter")}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{ marginRight: "6px" }}
        />
        <div>
          <Button className="min-w-[6rem] h-full" onClick={onAdd}>
            {i18next.t("g.add")}
          </Button>
        </div>
      </div>

      {(isPending || isSearching) && <LinearProgress />}
      {isLoadingError && <ListLoadError onRetry={refetch} />}
      {allFragments.length > 0 && items.length === 0 && !hasNextPage && !isSearching && (
        <div className="my-4 text-gray-600">{i18next.t("g.no-matches")}</div>
      )}
      {!isPending && !isLoadingError && allFragments.length === 0 && (
        <div className="flex items-center flex-col gap-4 pt-16">
          <UilMinusCircle className="size-10 text-gray-400 dark:text-gray-600" />
          <div className="text-gray-600 dark:text-gray-400 text-lg">
            {i18next.t("g.empty-list")}
          </div>
          <Button onClick={onAdd} size="sm">
            {i18next.t("fragments.create-first")}
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-3 my-4">
        {items?.map((item, index) => (
          <FragmentsListItem
            item={item}
            index={index}
            onPick={() => onPick?.(item.body)}
            onEdit={() => onEdit(item)}
            key={item.id}
          />
        ))}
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
    </div>
  );
}
