import { useEffect, useMemo, useState } from "react";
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

  // Rows that are not shown can fill the first page, as the pinned posts of a community do.
  const loadTop = async (options?: { staleTime: number }) => {
    let rows = await loadPage(undefined, options);
    for (let known = 0; rows.length > known && !rows.some(isShown); ) {
      known = rows.length;
      rows = eachOnce([...rows, ...(await loadPage(rows[known - 1], options))]);
    }
    return rows;
  };

  // The rows stay when a request fails; the next reload or scroll asks again.
  useEffect(() => {
    loadTop().then(
      (rows) => update(() => ({ rows, hasNextPage: rows.length > 0, isFirstLoaded: true })),
      () => update(() => ({ isFirstLoaded: true }))
    );
  }, [feed]);

  const loadNextPage = () => {
    const last = listed.rows[listed.rows.length - 1];
    if (listed.hasNextPage) {
      // What followed this row a minute ago can be something else now, such as after the last one.
      loadPage(last, { staleTime: 0 }).then(
        (page) =>
          update(({ rows }) => {
            // A reload has started over meanwhile: this page would hide a gap.
            if (rows[rows.length - 1]?.id !== last?.id) {
              return {};
            }
            const next = eachOnce([...rows, ...page]);
            // A page of known rows is the end too, or a moving ranking would be asked for ever.
            return { rows: next, hasNextPage: next.length > rows.length };
          }),
        () => {}
      );
    }
  };

  const reload = async () => {
    setIsReloading(true);
    try {
      const top = await loadTop({ staleTime: 0 });
      update(({ rows, hasNextPage }) => {
        if (!top.some(isShown)) {
          return {};
        }
        // Only what followed the last row of this page is known to follow it still. Another row that
        // is not in the page can be anywhere now, and the paging must not go on after that one.
        const at = rows.findIndex(({ id }) => id === top[top.length - 1].id);
        const next = at < 0 ? top : eachOnce([...top, ...rows.slice(at + 1)]);
        const isCut = next.length < rows.length || next.at(-1)?.id !== rows.at(-1)?.id;
        return { rows: next, hasNextPage: hasNextPage || isCut };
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
