import { useActiveAccount } from "@/core/hooks/use-active-account";
import { keepRowsOf, rowsPerPage, useFetchPagesWhile } from "@/core/hooks/use-fetch-pages-while";
import { LinearProgress } from "@/features/shared";
import { ListLoadError } from "@/features/shared/list-load-error";
import { Draft, getDraftsInfiniteQueryOptions } from "@ecency/sdk";
import { useInfiniteQuery } from "@tanstack/react-query";
import { UilMinusCircle } from "@tooni/iconscout-unicons-react";
import { Button } from "@ui/button";
import { FormControl } from "@ui/input";
import i18next from "i18next";
import { useEffect, useMemo, useRef, useState } from "react";
import useMount from "react-use/lib/useMount";
import { PostTemplatesListItem } from "./post-templates-list-item";
import { getAccessToken } from "@/utils";

// Templates are sparse among ordinary drafts, so pages are chain-fetched
// until at least this many templates have been accumulated, bounded by a
// page budget so a large draft library is never walked end to end.
const TEMPLATES_AUTO_FETCH_TARGET = 30;
const AUTO_FETCH_PAGE_BUDGET = 5;

interface Props {
  onApply: (draft: Draft) => void;
  onSave: () => void;
  canSave: boolean;
  confirmApply: boolean;
}

export function PostTemplatesList({ onApply, onSave, confirmApply, canSave }: Props) {
  const innerRef = useRef<HTMLInputElement | null>(null);

  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;
  const accessToken = username ? getAccessToken(username) : undefined;

  const [filter, setFilter] = useState("");

  const drafts = useInfiniteQuery({
    ...getDraftsInfiniteQueryOptions(username, accessToken, rowsPerPage(filter)),
    placeholderData: keepRowsOf(username)
  });
  const { data, isPending, isLoadingError, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } =
    drafts;

  // refetchOnMount is disabled app-wide; a template saved while this list was
  // unmounted (the dialog shows the save form then) must appear on return.
  useMount(() => {
    refetch();
  });

  const templates = useMemo(
    () =>
      (data?.pages.flatMap((page) => page.data) ?? []).filter((item) => item.meta?.postTemplate),
    [data]
  );

  const items = useMemo(
    () =>
      templates
        .filter((x) =>
          (x.meta?.templateName ?? x.title ?? "").toLowerCase().includes(filter.toLowerCase())
        )
        .sort((a, b) => (new Date(b.modified).getTime() > new Date(a.modified).getTime() ? 1 : -1)),
    [templates, filter]
  );

  const pagesLoaded = data?.pages.length ?? 0;

  const isLooking = useFetchPagesWhile(
    drafts,
    filter
      ? items.length === 0
      : templates.length < TEMPLATES_AUTO_FETCH_TARGET && pagesLoaded < AUTO_FETCH_PAGE_BUDGET
  );

  useEffect(() => {
    innerRef.current && innerRef.current.focus();
  }, []);

  return (
    <div>
      <div className="flex gap-4">
        <FormControl
          ref={innerRef}
          type="text"
          placeholder={i18next.t("post-templates.filter")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ marginRight: "6px" }}
        />
        <div>
          <Button
            className="h-full whitespace-nowrap"
            onClick={onSave}
            disabled={!canSave}
            title={canSave ? undefined : i18next.t("post-templates.empty-editor-hint")}
          >
            {i18next.t("post-templates.save-current")}
          </Button>
        </div>
      </div>

      {(isPending ||
        (items.length === 0 && (isFetchingNextPage || isLooking))) && <LinearProgress />}
      {isLoadingError && <ListLoadError onRetry={refetch} />}
      {!isPending && !isLoadingError && templates.length === 0 && !hasNextPage && !isFetchingNextPage && !isLooking && (
        <div className="flex items-center flex-col gap-4 pt-16">
          <UilMinusCircle className="size-10 text-gray-400 dark:text-gray-600" />
          <div className="text-gray-600 dark:text-gray-400 text-lg">
            {i18next.t("g.empty-list")}
          </div>
          <div className="text-sm text-gray-600 dark:text-gray-400 text-center">
            {i18next.t("post-templates.empty-list-hint")}
          </div>
        </div>
      )}

      {templates.length > 0 && items.length === 0 && !hasNextPage && !isLooking && (
        <div className="my-4 text-gray-600">{i18next.t("g.no-matches")}</div>
      )}

      <div className="flex flex-col gap-3 my-4">
        {items.map((item) => (
          <PostTemplatesListItem
            item={item}
            confirmApply={confirmApply}
            onApply={() => onApply(item)}
            key={item._id}
          />
        ))}
        {hasNextPage && (
          <div className="flex justify-center my-4">
            <Button
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
              isLoading={isFetchingNextPage}
            >
              {isFetchingNextPage ? i18next.t("g.loading") : i18next.t("post-templates.load-more")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
