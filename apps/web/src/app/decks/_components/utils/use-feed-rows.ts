import { useEffect, useMemo, useRef, useState } from "react";
import { type QueryKey, type UseQueryOptions, useQueryClient } from "@tanstack/react-query";
import { entryKey } from "@ecency/sdk";
import { uniqueBy } from "remeda";
import type { Entry } from "@/entities";

type FeedRow<T> = T & { id: string | number };

interface Listed<T> {
  feed: string;
  rows: FeedRow<T>[];
  hasNextPage: boolean;
  isFirstLoaded: boolean;
}

const nothingListed = <T>(feed: string): Listed<T> => ({
  feed,
  rows: [],
  hasNextPage: true,
  isFirstLoaded: false
});
const eachOnce = <T>(rows: FeedRow<T>[]) => uniqueBy(rows, (row) => row.id);
const indexOf = <T>(rows: FeedRow<T>[], row?: FeedRow<T>) =>
  rows.findIndex(({ id }) => id === row?.id);
const everyRow = () => true;

/**
 * Rows of a column that pages through a feed: in the order of the server, each once. `feed` names
 * what is listed; a new name starts over. Rows that are not shown still count for the paging, which
 * goes on after the last row the server sent.
 */
export function useFeedRows<K extends QueryKey, T = Entry>(
  feed: string,
  pageQuery: (since?: T) => UseQueryOptions<T[], Error, T[], K>,
  isShown: (row: T) => boolean = everyRow,
  idOf: (row: T) => string = (row) => entryKey(row as Entry)
) {
  const queryClient = useQueryClient();
  const [listed, setListed] = useState(() => nothingListed<T>(feed));
  const [isReloading, setIsReloading] = useState(false);
  // The last row when the next page could not be read. It may have been deleted.
  const failedAfter = useRef<string | number | undefined>(undefined);

  // While drawing, not in an effect: a cached page comes so fast that the column would go from the
  // rows of one feed to those of the next without having been empty.
  if (listed.feed !== feed) {
    setListed(nothingListed(feed));
  }

  // An answer for a feed that is not listed any more is dropped.
  const update = (change: (listed: Listed<T>) => Partial<Listed<T>>) =>
    setListed((current) => (current.feed === feed ? { ...current, ...change(current) } : current));

  const loadPage = async (since?: T, options?: { staleTime: number }): Promise<FeedRow<T>[]> => {
    const page = await queryClient.fetchQuery({ ...pageQuery(since), ...options });
    return (page ?? []).map((row) => ({ ...row, id: idOf(row) }));
  };

  // Pages after a row, or from the start, until they are enough or nothing follows.
  const loadRows = async (
    isEnough: (rows: FeedRow<T>[]) => boolean,
    since?: FeedRow<T>,
    options?: { staleTime: number }
  ) => {
    let rows: FeedRow<T>[] = [];
    let hasNextPage = true;
    while (hasNextPage && !isEnough(rows)) {
      const next = eachOnce([...rows, ...(await loadPage(rows.at(-1) ?? since, options))]);
      hasNextPage = next.length > rows.length;
      rows = next;
    }
    return { rows, hasNextPage };
  };
  // Rows that are not shown can fill the first page, as the pinned posts of a community do.
  const hasShown = (rows: FeedRow<T>[]) => rows.some(isShown);

  // The rows stay when a request fails; the next reload or scroll asks again.
  useEffect(() => {
    loadRows(hasShown).then(
      (top) => update(() => ({ ...top, isFirstLoaded: true })),
      () => update(() => ({ isFirstLoaded: true }))
    );
  }, [feed]);

  const loadNextPage = () => {
    const { rows: known, hasNextPage } = listed;
    const last = known.at(-1);
    if (hasNextPage) {
      // Loaded rows follow first when the last one has climbed. What followed it a minute ago can be
      // something else now, such as after the end.
      const hasUnknown = (rows: FeedRow<T>[]) => hasShown(rows.filter((r) => indexOf(known, r) < 0));
      loadRows(hasUnknown, last, { staleTime: 0 }).then(
        (next) =>
          update(({ rows }) =>
            // A reload has started over meanwhile: these rows would hide a gap.
            rows.at(-1)?.id === last?.id
              ? { ...next, rows: eachOnce([...rows, ...next.rows]) }
              : {}
          ),
        () => {
          failedAfter.current = last?.id;
        }
      );
    }
  };

  const reload = async () => {
    setIsReloading(true);
    try {
      const { rows: known } = listed;
      const hasFailed = known.length > 0 && failedAfter.current === known.at(-1)?.id;
      // The loaded rows go on below the last of these, once each of those above it is among them: a
      // missing one has moved down or is gone. A last one that is new starts the list over.
      const isEnough = (rows: FeedRow<T>[]) => {
        const at = indexOf(known, rows.at(-1));
        return at < 0 || (!hasFailed && known.slice(0, at).every((r) => indexOf(rows, r) >= 0));
      };
      const top = await loadRows((rows) => hasShown(rows) && isEnough(rows), undefined, {
        staleTime: 0
      });
      failedAfter.current = undefined;
      update(({ rows }) => {
        const at = indexOf(rows, top.rows.at(-1));
        return at < 0 || !top.hasNextPage
          ? top
          : { rows: eachOnce([...top.rows, ...rows.slice(at + 1)]) };
      });
    } catch (e) {}
    setIsReloading(false);
  };

  return {
    rows: useMemo(() => listed.rows.filter(isShown), [listed.rows, isShown]),
    hasNextPage: listed.hasNextPage,
    isFirstLoaded: listed.isFirstLoaded,
    isReloading,
    loadNextPage,
    reload
  };
}
