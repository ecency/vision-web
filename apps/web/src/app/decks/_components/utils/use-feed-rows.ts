import { useEffect, useRef, useState } from "react";
import { type QueryKey, type UseQueryOptions, useQueryClient } from "@tanstack/react-query";
import { entryKey } from "@ecency/sdk";
import { uniqueBy } from "remeda";
import type { Entry } from "@/entities";

export type FeedRow = Entry & Required<Pick<Entry, "id">>;

/**
 * Rows of a column that pages through a feed: in the order of the server, each once. A page is asked
 * for after the last row the server sent, so a column that hides rows still has to pass them all here.
 * `feed` names what is listed; a new name starts over.
 */
export function useFeedRows<K extends QueryKey>(
  feed: string,
  pageQuery: (since?: Entry) => UseQueryOptions<Entry[], Error, Entry[], K>
) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<FeedRow[]>([]);
  const [hasNextPage, setHasNextPage] = useState(true);
  const [isFirstLoaded, setIsFirstLoaded] = useState(false);
  const [isReloading, setIsReloading] = useState(false);

  // An answer for a feed that is not listed any more is dropped.
  const listedFeed = useRef(feed);
  const load = async (
    onPage: (page: FeedRow[]) => void,
    since?: Entry,
    options?: { staleTime: number }
  ) => {
    try {
      const page = await queryClient.fetchQuery({ ...pageQuery(since), ...options });
      if (listedFeed.current === feed) {
        onPage((page ?? []).map((entry) => ({ ...entry, id: entryKey(entry) })));
      }
    } catch (e) {
      // The rows stay; the next reload or scroll asks again.
    }
  };

  useEffect(() => {
    listedFeed.current = feed;
    setRows([]);
    setHasNextPage(true);
    setIsFirstLoaded(false);
    load((page) => {
      setRows(page);
      setHasNextPage(page.length > 0);
    }).then(() => listedFeed.current === feed && setIsFirstLoaded(true));
  }, [feed]);

  const loadNextPage = () => {
    if (hasNextPage) {
      load((page) => {
        setRows((prev) => uniqueBy([...prev, ...page], (row) => row.id));
        // A page of known rows is the end too, or a moving ranking would be asked for ever.
        setHasNextPage(page.some(({ id }) => !rows.some((row) => row.id === id)));
      }, rows[rows.length - 1]);
    }
  };

  const reload = async () => {
    setIsReloading(true);
    await load(
      (page) => {
        if (page.some(({ id }) => rows.some((row) => row.id === id))) {
          setRows((prev) => uniqueBy([...page, ...prev], (row) => row.id));
        } else if (page.length > 0) {
          // Too much was posted meanwhile: rows below this page would hide a gap.
          setRows(page);
          setHasNextPage(true);
        }
      },
      undefined,
      { staleTime: 0 }
    );
    setIsReloading(false);
  };

  return { rows, hasNextPage, isFirstLoaded, isReloading, loadNextPage, reload };
}
