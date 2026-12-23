import { useEffect, useMemo, useRef, useState } from "react";
import useLatest from "react-use/lib/useLatest";
import { type QueryKey, type UseQueryOptions, useQueryClient } from "@tanstack/react-query";
import { entryKey } from "@ecency/sdk";
import { uniqueBy } from "remeda";
import type { Entry } from "@/entities";
import { withRowsBelow } from "./with-next-rows";

type FeedRow<T> = T & { id: string | number };

interface Listed<T> {
  feed: string;
  rows: FeedRow<T>[];
  hasNextPage: boolean;
  isFirstLoaded: boolean;
  /** The last change was the next page, not a reload. */
  isNextPage: boolean;
}

const nothingListed = <T>(feed: string): Listed<T> => ({
  feed,
  rows: [],
  hasNextPage: true,
  isFirstLoaded: false,
  isNextPage: false
});
const eachOnce = <T>(rows: FeedRow<T>[]) => uniqueBy(rows, (row) => row.id);
const indexOf = <T>(rows: FeedRow<T>[], row?: FeedRow<T>) =>
  rows.findIndex(({ id }) => id === row?.id);
const everyRow = () => true;
/** How far a reload by date looks for a loaded row that is not in its place any more. */
const SEARCHED_ROWS = 100;

/**
 * Rows of a column that pages through a feed: in the order of the server, each once. `feed` names
 * what is listed; a new name starts over. Rows that are not shown still count for the paging, which
 * goes on after the last row the server sent.
 */
export function useFeedRows<K extends QueryKey, T = Entry>(
  feed: string,
  pageQuery: (since?: T) => UseQueryOptions<T[], Error, T[], K>,
  {
    isShown = everyRow,
    idOf = (row) => entryKey(row as Entry),
    isRanking = false
  }: {
    isShown?: (row: T) => boolean;
    idOf?: (row: T) => string;
    /** Rows can change places at any time. In a list by date that is rare, and shows at the top. */
    isRanking?: boolean;
  } = {}
) {
  const queryClient = useQueryClient();
  const [listed, setListed] = useState(() => nothingListed<T>(feed));
  const latest = useLatest(listed);
  const [isReloading, setIsReloading] = useState(false);
  // Last rows whose next page could not be read. They may have been deleted.
  const failedAfter = useRef(new Set<string | number | undefined>());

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

  // Pages after a row, or from the start, until they are enough or nothing follows. A row can come
  // twice, when it has moved between two requests: `read` counts it twice.
  const loadRows = async (
    isEnough: (rows: FeedRow<T>[], read: number) => boolean,
    since?: FeedRow<T>,
    options?: { staleTime: number }
  ) => {
    let rows: FeedRow<T>[] = [];
    let read = 0;
    let hasNextPage = true;
    while (hasNextPage && !isEnough(rows, read)) {
      const page = await loadPage(rows.at(-1) ?? since, options);
      const next = eachOnce([...rows, ...page]);
      hasNextPage = next.length > rows.length;
      rows = next;
      read += page.length;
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

  // What follows the known rows, read from one of them on. The rows below that one are read again.
  const loadBelow = (known: FeedRow<T>[], since = known.at(-1)) => {
    const last = known.at(-1);
    // Known rows come first when `since` is above the last one, or when that one has climbed.
    const hasUnknown = (rows: FeedRow<T>[]) => hasShown(rows.filter((r) => indexOf(known, r) < 0));
    // What followed a minute ago can be something else now, such as after the end.
    return loadRows(hasUnknown, since, { staleTime: 0 }).then(
      (next) => {
        failedAfter.current.delete(last?.id);
        update(({ rows }) =>
          // A reload has started over meanwhile: these rows would hide a gap.
          rows.at(-1)?.id === last?.id
            ? {
                ...next,
                rows: eachOnce([...rows.slice(0, indexOf(rows, since) + 1), ...next.rows]),
                isNextPage: true
              }
            : {}
        );
      },
      () => {
        failedAfter.current.add(last?.id);
      }
    );
  };

  const loadNextPage = () => {
    if (listed.hasNextPage) {
      loadBelow(listed.rows);
    }
  };

  const reload = async () => {
    setIsReloading(true);
    try {
      const { rows: known } = listed;
      // By date a known row is still followed by those that were loaded after it. Not when it has moved
      // itself: then another one is above it. And one missing above it has moved down, or is gone.
      const goesOnAsBefore = (rows: FeedRow<T>[]) => {
        const at = isRanking ? -1 : indexOf(known, rows.at(-1));
        return (
          at >= 0 &&
          known[at - 1]?.id === rows.at(-2)?.id &&
          (rows.length >= SEARCHED_ROWS ||
            known.slice(0, at).every((row) => indexOf(rows, row) >= 0))
        );
      };
      // In a ranking anything can have changed, so as many rows as there are by now are read again.
      // After the end one more, to know whether it still is the end.
      const length = () => latest.current.rows.length + (latest.current.hasNextPage ? 0 : 1);
      const top = await loadRows(
        (rows, read) => hasShown(rows) && (goesOnAsBefore(rows) || read >= length()),
        undefined,
        { staleTime: 0 }
      );
      const hasSameEnd = goesOnAsBefore(top.rows) && top.hasNextPage;
      update(({ rows }) => {
        const at = hasSameEnd ? indexOf(rows, top.rows.at(-1)) : -1;
        const next = at < 0 ? top : { rows: eachOnce([...top.rows, ...rows.slice(at + 1)]) };
        return { ...next, isNextPage: false };
      });
      // The reader waits for the page after the last row. That one may be gone, one just read is not.
      if (hasSameEnd && failedAfter.current.has(known.at(-1)?.id)) {
        await loadBelow(known, top.rows.at(-1));
      }
    } catch (e) {}
    setIsReloading(false);
  };

  return {
    rows: useMemo(() => listed.rows.filter(isShown), [listed.rows, isShown]),
    // A ranking can have something new at its end after a reload too.
    nextRows: isRanking && !listed.isNextPage ? undefined : withRowsBelow,
    hasNextPage: listed.hasNextPage,
    isFirstLoaded: listed.isFirstLoaded,
    isReloading,
    loadNextPage,
    reload
  };
}
