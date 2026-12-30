import { useEffect, useMemo, useState } from "react";
import { getWavesLatestFeedQueryOptions } from "@ecency/sdk";
import { WaveEntry } from "@/entities";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { QueryClient, useQueryClient } from "@tanstack/react-query";

async function fetchLatestWaves(queryClient: QueryClient, observer?: string) {
  const items = (await queryClient.fetchQuery(
    getWavesLatestFeedQueryOptions({ observer })
  )) as WaveEntry[];

  return items ?? [];
}

export function useWavesAutoRefresh(rows?: WaveEntry[], observer?: string) {
  // A wave the reader has just posted tops the list with the time of their own
  // clock (and a text post_id), so what is new is told from the first server row.
  const latest = rows?.find(({ post_id }) => typeof post_id !== "string");
  const [foundWaves, setNewWaves] = useState<WaveEntry[]>([]);
  // One the reader has posted can be found before it is added to the list.
  const newWaves = useMemo(
    () =>
      foundWaves.filter(
        (i) => !rows?.some((r) => r.author === i.author && r.permlink === i.permlink)
      ),
    [foundWaves, rows]
  );
  const [now, setNow] = useState(Date.now());
  const queryClient = useQueryClient();

  // When the viewer changes (login/logout), drop any queued popup waves: they
  // were polled under the previous observer and may include now-muted authors.
  useEffect(() => {
    setNewWaves([]);
  }, [observer]);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    // clearTimeout only cancels the next scheduled poll; a fetch already in
    // flight when observer/latest changes can still resolve afterwards. This
    // flag makes its continuation a no-op so it can't repopulate the popup with
    // stale-observer (e.g. now-muted) waves.
    let cancelled = false;

    async function check() {
      // Set first: a request that fails or hangs must not end the refresh.
      timer = setTimeout(check, 60000);
      setNow(Date.now());

      if (!latest) {
        return;
      }

      // Page one of the combined feed is the newest waves across every
      // container; surface the ones newer than the top of the loaded feed.
      const items = await fetchLatestWaves(queryClient, observer).catch(() => []);
      if (cancelled) {
        return;
      }
      EcencyEntriesCacheManagement.updateEntryQueryData(items);
      const latestTime = new Date(latest.created).getTime();
      const fresh = items.filter((i) => new Date(i.created).getTime() > latestTime);

      if (fresh.length > 0) {
        setNewWaves(fresh);
      }
    }

    check();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [latest, observer, queryClient]);

  return { newWaves, clear: () => setNewWaves([]), now };
}
