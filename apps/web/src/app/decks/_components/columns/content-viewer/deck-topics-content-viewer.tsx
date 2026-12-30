import React, { useMemo } from "react";
import { ListItemSkeleton, SearchListItem } from "../deck-items";
import { Button } from "@ui/button";
import { entryKey, getPostsRankedInfiniteQueryOptions } from "@ecency/sdk";
import { useInfiniteQuery } from "@tanstack/react-query";
import { arrowLeftSvg } from "@ui/svg";
import { useMounted } from "@/utils/use-mounted";
import { makeEntryPath } from "@/utils";
import { Entry } from "@/entities";
import { openInNewTab } from "@/utils/open-in-new-tab";
import i18next from "i18next";

interface Props {
  topic: string;
  backTitle?: string;
  onClose: () => void;
}

export const DeckTopicsContentViewer = ({ onClose, backTitle, topic }: Props) => {
  const { data, isPending, isError, refetch } = useInfiniteQuery(
    // Its rows show the post itself, nothing of the original of a cross-post.
    getPostsRankedInfiniteQueryOptions("trending", topic, 20, "", true, { resolvePosts: false })
  );

  const dataFlow = useMemo(
    () => data?.pages?.reduce((acc: Entry[], item: Entry[]) => [...acc, ...item], []) ?? [],
    [data]
  );
  // Posts from before stay when they can not be read again.
  const isFailed = isError && dataFlow.length === 0;
  const isMounted = useMounted();

  return (
    <div
      className={
        "deck-post-viewer deck-topic-content-viewer w-full " + (isMounted ? "visible" : "")
      }
    >
      <div className="deck-post-viewer-header">
        <div className="actions flex pt-3 mr-3">
          <Button
            appearance="link"
            onClick={() => {
              setTimeout(() => onClose(), 300);
            }}
            icon={arrowLeftSvg}
            iconPlacement="left"
          >
            {backTitle}
          </Button>
        </div>
        <div className="title p-3 flex">
          <span>#{topic}</span>
        </div>
      </div>
      <div>
        {dataFlow?.map((item: any, index: number) => (
          <div className="virtual-list-item" key={entryKey(item)}>
            <SearchListItem
              index={index + 1}
              entry={{
                ...item,
                toggleNotNeeded: true
              }}
              {...item}
              onMounted={() => {}}
              onEntryView={() =>
                openInNewTab(makeEntryPath(item.category, item.author, item.permlink))
              }
            ></SearchListItem>
          </div>
        ))}
        {isFailed && (
          <div className="p-4 text-center">
            <p className="mb-3">{i18next.t("g.server-error")}</p>
            <Button size="sm" onClick={() => refetch()}>
              {i18next.t("g.try-again")}
            </Button>
          </div>
        )}
        {!isPending && !isFailed && dataFlow.length === 0 && (
          <p className="p-4 text-center">{i18next.t("decks.columns.no-content")}</p>
        )}
        {isPending && (
          <div className="skeleton-list pt-0">
            {Array.from(Array(20).keys()).map((i) => (
              <div key={i}>
                <ListItemSkeleton />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
