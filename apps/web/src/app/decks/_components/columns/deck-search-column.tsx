import React, { useCallback, useContext, useEffect, useState } from "react";
import { ListItemSkeleton, SearchListItem } from "./deck-items";
import { GenericDeckWithDataColumn } from "./generic-deck-with-data-column";
import { SearchDeckGridItem } from "../types";
import { DraggableProvidedDragHandleProps } from "@hello-pangea/dnd";
import { DeckGridContext } from "../deck-manager";
import { DeckPostViewer } from "./content-viewer";
import { DeckSearchColumnSettings } from "./deck-column-settings/deck-search-column-settings";
import dayjs, { Dayjs } from "@/utils/dayjs";
import { DateOpt } from "../consts";
import usePrevious from "react-use/lib/usePrevious";
import { search } from "@ecency/sdk";
import i18next from "i18next";
import { Entry, SearchResult } from "@/entities";

interface Props {
  id: string;
  settings: SearchDeckGridItem["settings"];
  draggable?: DraggableProvidedDragHandleProps | null;
}

export const DeckSearchColumn = ({ id, settings, draggable }: Props) => {
  const [data, setData] = useState<SearchResult[]>([]);
  const [isReloading, setIsReloading] = useState(false);
  const [currentViewingEntry, setCurrentViewingEntry] = useState<Entry | null>(null);
  const [isFirstLoaded, setIsFirstLoaded] = useState(false);

  const { updateColumnIntervalMs } = useContext(DeckGridContext);
  const prevSettings = usePrevious(settings);

  const buildQuery = useCallback(() => {
    let q = settings.query;

    if (settings.author) {
      q += ` author:${settings.author}`;
    }

    if (settings.type) {
      q += ` type:${settings.type}`;
    }

    if (settings.category) {
      q += ` category:${settings.category}`;
    }

    if (settings.tags) {
      q += ` tag:${settings.tags}`;
    }

    return q;
  }, [settings.author, settings.category, settings.query, settings.tags, settings.type]);

  const fetchData = useCallback(async () => {
    if (data.length) {
      setIsReloading(true);
    }

    try {
      let sinceDate: undefined | Dayjs;

      if (settings.date) {
        switch (settings.date) {
          case DateOpt.W:
            sinceDate = dayjs().subtract(1, "week");
            break;
          case DateOpt.M:
            sinceDate = dayjs().subtract(1, "month");
            break;
          case DateOpt.Y:
            sinceDate = dayjs().subtract(1, "year");
            break;
          default:
            sinceDate = undefined;
        }
      }

      const since = sinceDate ? sinceDate.format("YYYY-MM-DDTHH:mm:ss") : undefined;

      const response = await search(
        buildQuery(),
        settings.sort ? settings.sort : "popularity",
        settings.hideLow ? "1" : "0",
        since
      );
      setData(response.results ?? []);
    } catch (e) {
    } finally {
      setIsReloading(false);
      setIsFirstLoaded(true);
    }
  }, [buildQuery, data.length, settings.date, settings.hideLow, settings.sort]);

  useEffect(() => {
    if (JSON.stringify(prevSettings) !== JSON.stringify(settings)) {
      setData([]);
      fetchData();
    }
  }, [fetchData, prevSettings, settings]);

  return (
    <GenericDeckWithDataColumn
      id={id}
      draggable={draggable}
      header={{
        title: settings.query,
        subtitle: i18next.t("decks.search-query"),
        icon: null,
        updateIntervalMs: settings.updateIntervalMs,
        setUpdateIntervalMs: (v) => updateColumnIntervalMs(id, v),
        additionalSettings: <DeckSearchColumnSettings id={id} settings={settings} />
      }}
      data={data}
      isExpanded={!!currentViewingEntry}
      isReloading={isReloading}
      isFirstLoaded={isFirstLoaded}
      onReload={() => fetchData()}
      skeletonItem={<ListItemSkeleton />}
      isVirtualScroll={false}
      contentViewer={
        currentViewingEntry ? (
          <DeckPostViewer
            entry={currentViewingEntry}
            onClose={() => setCurrentViewingEntry(null)}
            backTitle={i18next.t("decks.columns.search-query-value", { query: settings.query })}
          />
        ) : (
          <></>
        )
      }
    >
      {(item: any, measure: Function, index: number) => (
        <SearchListItem
          onMounted={() => measure()}
          marked={true}
          index={index + 1}
          entry={{
            ...item,
            toggleNotNeeded: true
          }}
          {...item}
          created={item.created_at}
          onEntryView={() => setCurrentViewingEntry(item)}
        ></SearchListItem>
      )}
    </GenericDeckWithDataColumn>
  );
};
