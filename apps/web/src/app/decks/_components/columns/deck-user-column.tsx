import React, { useContext, useState } from "react";
import { ListItemSkeleton, SearchListItem } from "./deck-items";
import { GenericDeckWithDataColumn } from "./generic-deck-with-data-column";
import { UserDeckGridItem } from "../types";
import { DraggableProvidedDragHandleProps } from "@hello-pangea/dnd";
import { USER_CONTENT_TYPES, userTitles } from "../consts";
import { DeckGridContext } from "../deck-manager";
import { DeckPostViewer } from "./content-viewer";
import { DeckContentTypeColumnSettings } from "./deck-column-settings/deck-content-type-column-settings";
import { useFeedRows } from "../utils";
import { InfiniteScrollLoader } from "./helpers";
import { Entry } from "@/entities";
import { getAccountPostsQueryOptions } from "@ecency/sdk";
import { useDataLimit } from "@/utils/data-limit";
import i18next from "i18next";

interface Props {
  id: string;
  settings: UserDeckGridItem["settings"];
  draggable?: DraggableProvidedDragHandleProps | null;
}

export const DeckUserColumn = ({ id, settings, draggable }: Props) => {
  const dataLimit = useDataLimit();
  const { username, contentType } = settings;
  const { rows, hasNextPage, isFirstLoaded, isReloading, loadNextPage, reload } = useFeedRows(
    `${username}/${contentType}/${dataLimit}`,
    (since) =>
      getAccountPostsQueryOptions(username, contentType, since?.author, since?.permlink, dataLimit)
  );
  const [currentViewingEntry, setCurrentViewingEntry] = useState<Entry | null>(null);

  const { updateColumnIntervalMs } = useContext(DeckGridContext);

  return (
    <GenericDeckWithDataColumn
      id={id}
      draggable={draggable}
      header={{
        title: "@" + settings.username.toLowerCase(),
        subtitle: userTitles[settings.contentType] ?? i18next.t("decks.user"),
        icon: null,
        updateIntervalMs: settings.updateIntervalMs,
        setUpdateIntervalMs: (v) => updateColumnIntervalMs(id, v),
        additionalSettings: (
          <DeckContentTypeColumnSettings
            contentTypes={USER_CONTENT_TYPES}
            settings={settings}
            id={id}
          />
        )
      }}
      data={rows}
      isVirtualScroll={false}
      isExpanded={!!currentViewingEntry}
      isReloading={isReloading}
      isFirstLoaded={isFirstLoaded}
      onReload={reload}
      skeletonItem={<ListItemSkeleton />}
      contentViewer={
        currentViewingEntry ? (
          <DeckPostViewer
            entry={currentViewingEntry}
            onClose={() => setCurrentViewingEntry(null)}
            backTitle={`@${settings.username}(${
              userTitles[settings.contentType] ?? i18next.t("decks.user")
            })`}
          />
        ) : (
          <></>
        )
      }
      afterDataSlot={<InfiniteScrollLoader data={rows} isEndReached={!hasNextPage} />}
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
          onAppear={() => {
            if (rows[rows.length - 1]?.id === item.id) {
              loadNextPage();
            }
          }}
          onEntryView={() => setCurrentViewingEntry(item)}
        ></SearchListItem>
      )}
    </GenericDeckWithDataColumn>
  );
};
