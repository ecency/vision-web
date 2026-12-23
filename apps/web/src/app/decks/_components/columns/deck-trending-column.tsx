import React, { useContext, useMemo, useState } from "react";
import { ListItemSkeleton, SearchListItem } from "./deck-items";
import { GenericDeckWithDataColumn } from "./generic-deck-with-data-column";
import { ReloadableDeckGridItem } from "../types";
import { DraggableProvidedDragHandleProps } from "@hello-pangea/dnd";
import { DeckGridContext } from "../deck-manager";
import { DeckPostViewer } from "./content-viewer";
import { Entry } from "@/entities";
import { entryKey, getPostsRankedQueryOptions } from "@ecency/sdk";
import { useDataLimit } from "@/utils/data-limit";
import i18next from "i18next";
import { useQuery } from "@tanstack/react-query";

interface Props {
  id: string;
  settings: ReloadableDeckGridItem["settings"];
  draggable?: DraggableProvidedDragHandleProps | null;
}

export const DeckTrendingColumn = ({ id, settings, draggable }: Props) => {
  const dataLimit = useDataLimit();
  const {
    data: entries,
    isFetched,
    isRefetching,
    refetch
  } = useQuery({
    ...getPostsRankedQueryOptions("trending", "", "", dataLimit),
    refetchOnMount: true
  });
  const data = useMemo(
    () => (entries ?? []).map((entry) => ({ ...entry, id: entryKey(entry) })),
    [entries]
  );
  const [currentViewingEntry, setCurrentViewingEntry] = useState<Entry | null>(null);

  const { updateColumnIntervalMs } = useContext(DeckGridContext);

  return (
    <GenericDeckWithDataColumn
      id={id}
      draggable={draggable}
      header={{
        title: i18next.t("decks.trending"),
        subtitle: i18next.t("decks.posts"),
        icon: null,
        updateIntervalMs: settings.updateIntervalMs,
        setUpdateIntervalMs: (v) => updateColumnIntervalMs(id, v)
      }}
      data={data}
      isExpanded={!!currentViewingEntry}
      isReloading={isRefetching}
      isFirstLoaded={isFetched}
      onReload={() => refetch()}
      skeletonItem={<ListItemSkeleton />}
      contentViewer={
        currentViewingEntry ? (
          <DeckPostViewer
            entry={currentViewingEntry}
            onClose={() => setCurrentViewingEntry(null)}
            backTitle={i18next.t("decks.columns.trending")}
          />
        ) : (
          <></>
        )
      }
    >
      {(item: any, measure: Function, index: number) => (
        <SearchListItem
          onMounted={() => measure()}
          index={index + 1}
          entry={{
            ...item,
            toggleNotNeeded: true
          }}
          {...item}
          onEntryView={() => setCurrentViewingEntry(item)}
        />
      )}
    </GenericDeckWithDataColumn>
  );
};
