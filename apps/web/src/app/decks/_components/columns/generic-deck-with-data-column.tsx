import React, { JSX, useLayoutEffect, useMemo, useRef, useState } from "react";
import useLatest from "react-use/lib/useLatest";
import { AutoSizer, CellMeasurer, CellMeasurerCache, List } from "react-virtualized";
import { DeckProps, GenericDeckColumn } from "./generic-deck-column";
import { noContentSvg } from "../icons";
import { Button } from "@ui/button";
import { upArrowSvg } from "@ui/svg";
import i18next from "i18next";
import { withNextRows } from "../utils";

type DataItem = Omit<any, "id"> & Required<{ id: string | number }>;

export interface DeckWithDataProps
  extends DeckProps<
    (item: any, measure: Function, index: number, isLast: boolean) => JSX.Element
  > {
  data: DataItem[];
  /** Names what is listed, where `data` can change to another list at once. */
  listId?: string;
  skeletonItem: JSX.Element;
  contentViewer?: JSX.Element;
  overlay?: JSX.Element;
  /** Which rows are on screen when `data` is listed after `before`. */
  nextRows?: (visible: any[], data: any[], before: any[]) => any[];
  isVirtualScroll?: boolean;
  isFirstLoaded: boolean;
  afterDataSlot?: JSX.Element;
}

export const GenericDeckWithDataColumn = ({
  header,
  data,
  listId,
  onReload,
  draggable,
  isReloading,
  children,
  skeletonItem,
  id,
  contentViewer,
  isExpanded,
  overlay,
  nextRows = withNextRows,
  isVirtualScroll = true,
  isFirstLoaded,
  afterDataSlot
}: DeckWithDataProps) => {
  const scrollContentRef = useRef<HTMLDivElement | null>(null);

  const [listed, setListed] = useState<{ data: DataItem[]; listId?: string }>({ data: [] });
  const [visibleData, setVisibleData] = useState<DataItem[]>([]);
  // Set while drawing: the rows never see a longer list while the last of them still counts as its end.
  if (listed.data !== data) {
    setListed({ data, listId });
    setVisibleData(
      listed.listId !== listId || visibleData.length === 0 || data.length === 0
        ? data
        : nextRows(visibleData, data, listed.data)
    );
  }
  const hasNewData = data.some(({ id }) => !visibleData.some((row) => row.id === id));
  const rowsRef = useLatest(visibleData);

  const cache = useMemo(
    () =>
      new CellMeasurerCache({
        defaultHeight: 431,
        fixedWidth: true,
        defaultWidth: Math.min(400, window.innerWidth),
        // A height belongs to a row, wherever it moves.
        keyMapper: (index) => rowsRef.current[index]?.id
      }),
    []
  );
  // The list keeps the place of each row until it is told that there are others.
  const listRef = useRef<List | null>(null);
  useLayoutEffect(() => listRef.current?.recomputeRowHeights(), [visibleData]);

  // Not when the rows on screen all wait to be replaced: nothing goes on below them.
  const isEndOnScreen = visibleData.some(({ id }) => data.some((row) => row.id === id));
  const renderRow = (index: number, measure: Function) =>
    children(
      visibleData[index],
      measure,
      index,
      isEndOnScreen && index === visibleData.length - 1
    );

  const virtualScrollContent = (
    <AutoSizer>
      {({ height, width }) => (
        <List
          ref={listRef}
          overscanRowCount={8}
          height={height}
          width={width}
          rowCount={visibleData.length}
          rowRenderer={({ key, index, style, parent }) => (
            <CellMeasurer
              cache={cache}
              columnIndex={0}
              key={visibleData[index].id + key}
              parent={parent}
              rowIndex={index}
            >
              {({ measure, registerChild }) => {
                return (
                  <div
                    key={visibleData[index].id + key}
                    ref={registerChild as any}
                    className="virtual-list-item"
                    style={style}
                  >
                    {renderRow(index, measure)}
                  </div>
                );
              }}
            </CellMeasurer>
          )}
          deferredMeasurementCache={cache}
          rowHeight={cache.rowHeight}
        />
      )}
    </AutoSizer>
  );

  const nativeScrollContent = (
    <div ref={scrollContentRef} className="native-scroll-content">
      {visibleData.map(({ id }, index) => (
        <div className="virtual-list-item" key={id}>
          {renderRow(index, () => {})}
        </div>
      ))}
      {isEndOnScreen && afterDataSlot}
    </div>
  );

  return (
    <GenericDeckColumn
      id={id}
      header={header}
      isReloading={isReloading}
      isExpanded={isExpanded}
      onReload={onReload}
      draggable={draggable}
    >
      <div className={"new-coming-data " + (hasNewData ? "active" : "")}>
        <Button
          size="xs"
          icon={upArrowSvg}
          onClick={() => {
            setVisibleData(data);
            scrollContentRef.current?.scrollTo(0, 0);
          }}
        >
          {i18next.t("decks.columns.new-data-available")}
        </Button>
      </div>
      {isFirstLoaded &&
        data.length > 0 &&
        (isVirtualScroll ? virtualScrollContent : nativeScrollContent)}
      {isFirstLoaded && data.length === 0 && (
        <div className="no-content [&>svg]:size-16">
          {noContentSvg}
          <p>{i18next.t("decks.columns.no-content")}</p>
        </div>
      )}
      {!isFirstLoaded && (
        <div className="skeleton-list">
          {Array.from(Array(20).keys()).map((i) => (
            <div key={i}>{skeletonItem}</div>
          ))}
        </div>
      )}
      {contentViewer}
      {overlay && <div className="deck-overlay">{overlay}</div>}
    </GenericDeckColumn>
  );
};
