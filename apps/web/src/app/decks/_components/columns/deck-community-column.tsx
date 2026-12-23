import React, { useContext, useState } from "react";
import { ListItemSkeleton, SearchListItem } from "./deck-items";
import { GenericDeckWithDataColumn } from "./generic-deck-with-data-column";
import { CommunityDeckGridItem } from "../types";
import { DraggableProvidedDragHandleProps } from "@hello-pangea/dnd";
import { COMMUNITY_CONTENT_TYPES, communityTitles } from "../consts";
import { DeckGridContext } from "../deck-manager";
import { DeckPostViewer } from "./content-viewer";
import { DeckContentTypeColumnSettings } from "./deck-column-settings/deck-content-type-column-settings";
import { useFeedRows } from "../utils";
import { InfiniteScrollLoader } from "./helpers";
import { Entry } from "@/entities";
import { getPostsRankedQueryOptions } from "@ecency/sdk";
import i18next from "i18next";
import { useDataLimit } from "@/utils/data-limit";

interface Props {
  id: string;
  settings: CommunityDeckGridItem["settings"];
  draggable?: DraggableProvidedDragHandleProps | null;
}

const isNotPinned = (row: Entry) => !row.stats?.is_pinned;

export const DeckCommunityColumn = ({ id, settings, draggable }: Props) => {
  const dataLimit = useDataLimit();
  const { tag, contentType } = settings;
  const { rows, nextRows, hasNextPage, isFirstLoaded, isReloading, loadNextPage, reload } =
    useFeedRows(
      `${tag}/${contentType}/${dataLimit}`,
      (since) =>
        getPostsRankedQueryOptions(contentType, since?.author, since?.permlink, dataLimit, tag),
      { isShown: isNotPinned, isRanking: contentType !== "created" }
    );
  const [currentViewingEntry, setCurrentViewingEntry] = useState<Entry | null>(null);

  const { updateColumnIntervalMs } = useContext(DeckGridContext);

  return (
    <GenericDeckWithDataColumn
      id={id}
      draggable={draggable}
      header={{
        title: settings.username.toLowerCase(),
        subtitle: communityTitles[settings.contentType] ?? i18next.t("decks.user"),
        icon: null,
        updateIntervalMs: settings.updateIntervalMs,
        setUpdateIntervalMs: (v) => updateColumnIntervalMs(id, v),
        additionalSettings: (
          <DeckContentTypeColumnSettings
            contentTypes={COMMUNITY_CONTENT_TYPES}
            settings={settings}
            id={id}
          />
        )
      }}
      data={rows}
      nextRows={nextRows}
      isVirtualScroll={false}
      isReloading={isReloading}
      isExpanded={!!currentViewingEntry}
      isFirstLoaded={isFirstLoaded}
      onReload={reload}
      skeletonItem={<ListItemSkeleton />}
      afterDataSlot={<InfiniteScrollLoader data={rows} isEndReached={!hasNextPage} />}
      contentViewer={
        currentViewingEntry ? (
          <DeckPostViewer
            entry={currentViewingEntry}
            onClose={() => setCurrentViewingEntry(null)}
            backTitle={`${settings.username}(${communityTitles[settings.contentType]})`}
          />
        ) : undefined
      }
    >
      {(item: any, measure: Function, index: number, isLast: boolean) => (
        <SearchListItem
          index={index + 1}
          entry={{
            ...item,
            toggleNotNeeded: true
          }}
          {...item}
          onMounted={() => measure()}
          onAppear={() => isLast && loadNextPage()}
          onEntryView={() => setCurrentViewingEntry(item)}
        ></SearchListItem>
      )}
    </GenericDeckWithDataColumn>
  );
};
