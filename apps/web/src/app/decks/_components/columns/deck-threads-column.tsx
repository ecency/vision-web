import { AVAILABLE_THREAD_HOSTS } from "@/features/waves";
import { DeckThreadEditItem, DeckThreadItemSkeleton, ThreadItem } from "./deck-items";
import { DeckThreadItemViewer } from "./content-viewer";
import { GenericDeckWithDataColumn } from "./generic-deck-with-data-column";
import React, { useContext, useRef, useState } from "react";
import { WavesDeckGridItem } from "../types";
import { DraggableProvidedDragHandleProps } from "@hello-pangea/dnd";
import { DeckGridContext } from "../deck-manager";
import {
  DeckThreadsColumnManagerContext,
  DeckThreadsContext,
  IdentifiableEntry,
  ThreadItemEntry,
  withDeckThreadsColumnManager
} from "./deck-threads-manager";
import dayjs from "@/utils/dayjs";
import { withRowsBelow } from "../utils";
import { InfiniteScrollLoader } from "./helpers";
import i18next from "i18next";
import { entryKey, getContentQueryOptions } from "@ecency/sdk";
import { useQueryClient } from "@tanstack/react-query";
import useMount from "react-use/lib/useMount";
import useUnmount from "react-use/lib/useUnmount";
import useUpdateEffect from "react-use/lib/useUpdateEffect";
import { uniqueBy } from "remeda";

interface Props {
  id: string;
  settings: WavesDeckGridItem["settings"];
  draggable?: DraggableProvidedDragHandleProps | null;
}

const MAX_ERROR_ATTEMPTS = 3;
const ERROR_ATTEMPTS_INTERVALS: Record<number, number> = {
  0: 3000,
  1: 10000,
  2: 20000,
  3: 30000
};

interface LoadedWaves {
  rows: IdentifiableEntry[];
  /** Hosts that have no older page. */
  endedHosts: string[];
}

const newestFirst = (rows: IdentifiableEntry[]) =>
  uniqueBy(rows, ({ id }) => id).sort((a, b) =>
    dayjs(a.created).isAfter(dayjs(b.created)) ? -1 : 1
  );

/** Where a host goes on. Not the container of its last row: a late wave puts an older one above it. */
const oldestContainer = (rows: IdentifiableEntry[], host: string) =>
  rows
    .filter((row) => row.host === host)
    .map(({ container }) => container)
    .sort((a, b) => dayjs(a.created).diff(dayjs(b.created)))
    .at(0);

const withOlderPage = (
  waves: LoadedWaves,
  page: IdentifiableEntry[],
  { host, id }: IdentifiableEntry
): LoadedWaves => {
  const { rows, endedHosts } = waves;
  // A reload has started over meanwhile: this page would hide a gap.
  if (oldestContainer(rows, host)?.id !== id) {
    return waves;
  }
  return {
    rows: newestFirst([...rows, ...page]),
    endedHosts: page.length > 0 ? endedHosts : [...endedHosts, host]
  };
};

/**
 * Rows of older containers stay, but a host starts over when its newest page has none of its rows:
 * they would hide a gap. An empty page is no gap: that node is behind, a host never loses all its waves.
 */
const withNewestPage = (
  { rows, endedHosts }: LoadedWaves,
  page: IdentifiableEntry[]
): LoadedWaves => {
  const hostsWithGap: string[] = AVAILABLE_THREAD_HOSTS.filter((host) => {
    const hostPage = page.filter((row) => row.host === host);
    return hostPage.length > 0 && !hostPage.some(({ id }) => rows.some((row) => row.id === id));
  });
  return {
    rows: newestFirst([
      ...page,
      ...rows.filter(
        ({ host, container }) =>
          !hostsWithGap.includes(host) && !page.some((row) => row.container.id === container.id)
      )
    ]),
    endedHosts: endedHosts.filter((host) => !hostsWithGap.includes(host))
  };
};

/** Each host goes on below its own last wave. */
const withWavesBelow = (visible: IdentifiableEntry[], data: IdentifiableEntry[]) =>
  newestFirst(
    AVAILABLE_THREAD_HOSTS.flatMap((host) => {
      const isOfHost = (row: IdentifiableEntry) => row.host === host;
      return withRowsBelow(visible.filter(isOfHost), data.filter(isOfHost));
    })
  );

const DeckThreadsColumnComponent = ({ id, settings, draggable }: Props) => {
  const { reloadCount } = useContext(DeckThreadsContext);
  const { fetch } = useContext(DeckThreadsColumnManagerContext);
  const queryClient = useQueryClient();

  const [{ rows: data, endedHosts }, setWaves] = useState<LoadedWaves>({
    rows: [],
    endedHosts: []
  });

  const [isReloading, setIsReloading] = useState(false);
  const [isFirstLoaded, setIsFirstLoaded] = useState(false);
  const [currentViewingEntry, setCurrentViewingEntry] = useState<IdentifiableEntry | null>(null);
  const [currentHighlightedEntry, setCurrentHighlightedEntry] = useState<string | undefined>(
    undefined
  );
  const [currentEditingEntry, setCurrentEditingEntry] = useState<ThreadItemEntry | null>(null);
  /** Hosts whose older page could not be read. It is asked for again by a timer. */
  const [failedHosts, setFailedHosts] = useState<string[]>([]);
  // The row whose edit was sent and is not read back yet.
  const [savedKey, setSavedKey] = useState<string | null>(null);

  const { updateColumnIntervalMs } = useContext(DeckGridContext);
  const retryTimeouts = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const fetchData = async (lastContainer?: IdentifiableEntry, retries = 0) => {
    setFailedHosts((failed) => failed.filter((host) => lastContainer && host !== lastContainer.host));
    setIsReloading(isFirstLoaded);

    try {
      const hosts = AVAILABLE_THREAD_HOSTS.filter((h) =>
        settings.host === "all" ? true : h === settings.host
      );
      if (lastContainer) {
        const page = (await fetch(hosts, [lastContainer])) as IdentifiableEntry[];
        setWaves((waves) => withOlderPage(waves, page, lastContainer));
      } else {
        const page = (await fetch(hosts, undefined, isFirstLoaded)) as IdentifiableEntry[];
        setWaves((waves) => withNewestPage(waves, page));
      }
    } catch (e) {
      if (retries < MAX_ERROR_ATTEMPTS && lastContainer) {
        const { host } = lastContainer;
        setFailedHosts((failed) => [...failed, host]);
        clearTimeout(retryTimeouts.current[host]);
        retryTimeouts.current[host] = setTimeout(() => {
          fetchData(lastContainer, retries + 1);
        }, ERROR_ATTEMPTS_INTERVALS[retries]);
      }
      console.error(e);
    } finally {
      setIsReloading(false);
      setIsFirstLoaded(true);
    }
  };

  useMount(() => {
    fetchData();
  });
  useUpdateEffect(() => {
    fetchData();
  }, [reloadCount]);
  useUnmount(() => Object.values(retryTimeouts.current).forEach(clearTimeout));

  return (
    <GenericDeckWithDataColumn
      id={id}
      draggable={draggable}
      header={{
        title:
          settings.host === "all"
            ? i18next.t("decks.columns.all-thread-hosts")
            : settings.host.toLowerCase(),
        subtitle: i18next.t("decks.columns.threads"),
        icon: null,
        updateIntervalMs: settings.updateIntervalMs,
        setUpdateIntervalMs: (v) => updateColumnIntervalMs(id, v)
      }}
      data={data}
      nextRows={withWavesBelow}
      isReloading={isReloading}
      isVirtualScroll={["ecency.waves", "liketu.moments"].includes(settings.host)}
      isExpanded={!!currentViewingEntry}
      isFirstLoaded={isFirstLoaded}
      onReload={() => fetchData()}
      skeletonItem={<DeckThreadItemSkeleton />}
      contentViewer={
        currentViewingEntry ? (
          <DeckThreadItemViewer
            entry={currentViewingEntry}
            onClose={() => setCurrentViewingEntry(null)}
            backTitle={`${settings.host}`}
            highlightedEntry={currentHighlightedEntry}
          />
        ) : undefined
      }
      afterDataSlot={
        settings.host !== "all" ? (
          <InfiniteScrollLoader
            isEndReached={endedHosts.includes(settings.host)}
            data={data}
            failed={failedHosts.includes(settings.host)}
            endReachedLabel={i18next.t("decks.columns.end-reached")}
          />
        ) : (
          <></>
        )
      }
    >
      {(item: IdentifiableEntry, measure: Function, index: number) => (
        <>
          {currentEditingEntry && entryKey(currentEditingEntry) === entryKey(item) && (
            <DeckThreadEditItem
              entry={item}
              onSuccess={(saved) => {
                // By now the form may be open for another row.
                setCurrentEditingEntry((open) =>
                  open && entryKey(open) === entryKey(item) ? null : open
                );
                // Saved without a change it is the row itself: there is nothing to wait for.
                if (saved !== item) setSavedKey(entryKey(item));
              }}
            />
          )}
          <ThreadItem
            visible={!currentEditingEntry || entryKey(currentEditingEntry) !== entryKey(item)}
            initialEntry={item}
            onMounted={() => measure()}
            onAppear={() => {
              // Runs on every render of a row in view, so also right after a page has failed.
              if (isReloading || [...failedHosts, ...endedHosts].includes(item.host)) {
                return;
              }
              if (data.filter(({ host }) => host === item.host).at(-1)?.id === item.id) {
                fetchData(oldestContainer(data, item.host));
              }
            }}
            onEntryView={() => setCurrentViewingEntry(item)}
            onResize={() => measure()}
            onEdit={(entry) => {
              setSavedKey(null);
              setCurrentEditingEntry(entry);
            }}
            onSeeFullThread={async () => {
              try {
                const entry = (await queryClient.fetchQuery(
                  getContentQueryOptions(item.parent_author!, item.parent_permlink!)
                )) as IdentifiableEntry;
                if (entry) {
                  entry.id = entryKey(entry);
                  entry.host = item.host;
                  setCurrentViewingEntry(entry);
                  setCurrentHighlightedEntry(`${item.author}/${item.permlink}`);
                }
              } catch (e) {}
            }}
            triggerPendingStatus={savedKey === entryKey(item)}
          />
        </>
      )}
    </GenericDeckWithDataColumn>
  );
};

export const DeckThreadsColumn = withDeckThreadsColumnManager(DeckThreadsColumnComponent);
