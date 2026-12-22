import React, { JSX, useEffect, useMemo, useRef, useState } from "react";
import { AutoSizer, CellMeasurer, CellMeasurerCache, List } from "react-virtualized";
import { DeckProps, GenericDeckColumn } from "./generic-deck-column";
import { noContentSvg } from "../icons";
import { Button } from "@ui/button";
import { upArrowSvg } from "@ui/svg";
import i18next from "i18next";

type DataItem = Omit<any, "id"> & Required<{ id: string | number }>;

export interface DeckWithDataProps
  extends DeckProps<(item: any, measure: Function, index: number) => JSX.Element> {
  data: DataItem[];
  /** Names what is listed, where `data` can change to another list at once. */
  listId?: string;
  skeletonItem: JSX.Element;
  contentViewer?: JSX.Element;
  overlay?: JSX.Element;
  newDataComingCondition?: (data: DataItem[]) => boolean;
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
  newDataComingCondition,
  isVirtualScroll = true,
  isFirstLoaded,
  afterDataSlot
}: DeckWithDataProps) => {
  const scrollContentRef = useRef<HTMLDivElement | null>(null);

  const [visibleData, setVisibleData] = useState<DataItem[]>([]);
  const [hasNewData, setHasNewData] = useState(false);
  const previousData = useRef<DataItem[]>([]);
  const previousListId = useRef(listId);

  const cache = useMemo(
    () =>
      new CellMeasurerCache({
        defaultHeight: 431,
        fixedWidth: true,
        defaultWidth: Math.min(400, window.innerWidth)
      }),
    []
  );

  // Rows on screen do not move by themselves: more rows below them are shown at once, anything
  // else that is new waits for the reader behind the button.
  useEffect(() => {
    const previous = previousData.current;
    previousData.current = data;
    const isOtherList = previousListId.current !== listId;
    previousListId.current = listId;

    const isNextPage =
      data.length > previous.length && previous.every(({ id }, i) => data[i].id === id);
    const shouldReplace = newDataComingCondition
      ? newDataComingCondition(data)
      : isOtherList || visibleData.length === 0 || data.length === 0;

    if (shouldReplace) {
      setVisibleData(data);
      setHasNewData(false);
    } else if (isNextPage && !newDataComingCondition) {
      setVisibleData([...visibleData, ...data.slice(previous.length)]);
    } else {
      setHasNewData(data.some(({ id }) => !visibleData.some((row) => row.id === id)));
    }
  }, [data]);

  const virtualScrollContent = (
    <AutoSizer>
      {({ height, width }) => (
        <List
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
                    {children(visibleData[index], measure, index)}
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
      {visibleData.map((item, index) => (
        <div
          className="virtual-list-item"
          key={visibleData[index].id}
        >
          {children(visibleData[index], () => {}, index)}
        </div>
      ))}
      {/* Not below rows that wait to be replaced: the end of the list is not in sight there. */}
      {visibleData.at(-1)?.id === data.at(-1)?.id && afterDataSlot}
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
            setHasNewData(false);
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
