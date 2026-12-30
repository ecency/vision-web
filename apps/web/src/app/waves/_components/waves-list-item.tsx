"use client";

import { useActiveAccount } from "@/core/hooks/use-active-account";

import { Entry, WaveEntry } from "@/entities";
import { WavesListItemHeader } from "@/app/waves/_components/waves-list-item-header";
import React, { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WaveActions, WaveForm } from "@/features/waves";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import "./waves-list-item.scss";
import { usePathname, useRouter } from "next/navigation";
import { classNameObject } from "@ui/util";
import { PollWidget, useEntryPollExtractor } from "@/features/polls";
import { Modal, ModalHeader } from "@ui/modal";
import i18next from "i18next";
import { useInViewport } from "react-in-viewport";
import { useCollectPageViewEvent } from "@/api/mutations";
import { useMutedUsers, useWaveImageGrid } from "@/app/waves/_hooks";
import { PostContentRenderer } from "@/features/shared";
import { useQuery } from "@tanstack/react-query";
import { getPromotedPostsQuery, isHiddenPost } from "@ecency/sdk";
import clsx from "clsx";
import {
  WAVES_FEED_SCROLL_STORAGE_KEY,
  WavesFeedScrollState,
  WavesFeedType
} from "@/app/waves/_constants";
import { useOptionalWavesTagFilter } from "@/app/waves/_context";
import { openInNewTab } from "@/utils/open-in-new-tab";
import { useGlobalStore } from "@/core/global-store";
import { WaveNsfwGate } from "@/app/waves/_components/wave-nsfw-gate";
import { waveNeedsNsfwCover, withNsfwHint } from "@/app/waves/_utils/wave-nsfw";

const INTERACTIVE_SELECTOR =
  "a,button,input,textarea,select,img,[role='button'],[role='link'],[role='menuitem'],[contenteditable='true']";

interface Props {
  item: WaveEntry;
  i: number;
  commentSlot?: ReactNode;
  onExpandReplies?: () => void;
  interactable?: boolean;
  now?: number;
  currentHost?: string;
  feedType?: WavesFeedType;
  className?: string;
  style?: React.CSSProperties;
  onAnimationEnd?: React.AnimationEventHandler<HTMLDivElement>;
}

/** Of two numbers that are read at different times, the one that changed last. */
function useChangedLast(a: number, b: number) {
  const [seen, setSeen] = useState({ a, b, last: Math.max(a, b) });
  if (seen.a !== a || seen.b !== b) {
    setSeen({ a, b, last: seen.a !== a ? a : b });
  }
  return seen.last;
}

export const WavesListItem = React.memo(function WavesListItem({
  item,
  commentSlot,
  onExpandReplies,
  interactable = true,
  now,
  currentHost,
  feedType,
  className,
  style,
  onAnimationEnd
}: Props) {
  const { activeUser } = useActiveAccount();

  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const { inViewport } = useInViewport(rootRef);

  const tagFilter = useOptionalWavesTagFilter();

  const handleTagClick = useCallback(
    (tag: string) => {
      if (!tagFilter) {
        return;
      }

      if (pathname !== "/waves") {
        router.push(`/waves?tag=${encodeURIComponent(tag)}`);
      } else {
        tagFilter.setSelectedTag(tag);
      }
    },
    [pathname, router, tagFilter]
  );

  const [showEditModal, setShowEditModal] = useState(false);

  const { data: entry } =
    useQuery(EcencyEntriesCacheManagement.getEntryQuery<WaveEntry>(item));
  // The cached entry counts the replies sent from here, the row those of others when the list was
  // read again.
  const children = useChangedLast(item.children, entry?.children ?? 0);
  const shownEntry = useMemo(() => ({ ...item, ...entry, children }), [item, entry, children]);
  // The next reply sent from here counts on from what is shown.
  const { setRepliesCount } = EcencyEntriesCacheManagement.useUpdateRepliesCount(item);
  useEffect(() => {
    if (entry && entry.children !== children) {
      setRepliesCount(children);
    }
  }, [children]);
  const { data: mutedUsers = [] } = useMutedUsers();
  const { data: promoted } = useQuery({
    ...getPromotedPostsQuery<Entry>("waves"),
    // Every row asks: after a failure only the first ones, not all that come later.
    retryOnMount: false
  });
  const hasPromoted = useMemo(
    () =>
      promoted?.some(
        ({ author, permlink }) => author === entry?.author && permlink === entry.permlink
      ),
    [promoted, entry]
  );

  const poll = useEntryPollExtractor(entry);
  const { mutateAsync: collectPageView } = useCollectPageViewEvent(
    `@${item.author}/${item.permlink}`
  );

  const isHidden = useMemo(
    () => isHiddenPost(entry?.net_rshares, entry?.stats?.total_votes ?? entry?.active_votes?.length ?? 0),
    [entry?.net_rshares, entry?.stats?.total_votes, entry?.active_votes?.length]
  );

  const isCommunityMuted = entry?.stats?.gray;
  const isMuted =
    mutedUsers.includes(item.author) || isHidden || isCommunityMuted;

  useEffect(() => {
    if (inViewport) {
      collectPageView();
    }
  }, [collectPageView, inViewport]);

  useWaveImageGrid(contentRef, isMuted ? undefined : entry?.body);

  // `item` is the row the waves API returned and the only place its image-check
  // flag lives; `entry` may be a chain refetch that replaced it. Either can carry
  // the author's own nsfw tag. A viewer who turned NSFW on globally sees no cover.
  const globalNsfw = useGlobalStore((s) => s.nsfw);
  const [nsfwRevealed, setNsfwRevealed] = useState(false);
  const nsfwFlagged = waveNeedsNsfwCover(item, entry);
  const nsfwCovered = nsfwFlagged && !globalNsfw && !nsfwRevealed;

  const status = "default";

  const isFromInteractiveElement = useCallback(
    (target: EventTarget | null) => {
      // An icon inside a button is an SVG element.
      if (!(target instanceof Element)) {
        return false;
      }

      // What is done in a dialog that the card has opened comes up here too.
      if (!rootRef.current?.contains(target)) {
        return true;
      }

      const closestInteractive = target.closest(INTERACTIVE_SELECTOR);

      return closestInteractive !== null && closestInteractive !== rootRef.current;
    },
    []
  );

  // A covered wave carries the verdict to its own page in the link, in this tab
  // or a new one: that page reads the chain, which has no verdict. Only while it
  // is covered here, so a viewer who already chose to see it is not asked again.
  const wavePath = useMemo(
    () => withNsfwHint(`/waves/${item.author}/${item.permlink}`, nsfwCovered),
    [item.author, item.permlink, nsfwCovered]
  );

  const openWave = useCallback(
    (inNewTab: boolean) => {
      if (!interactable) {
        return;
      }

      if (inNewTab) {
        openInNewTab(wavePath);
      } else {
        if (typeof window !== "undefined") {
          const scrollState: WavesFeedScrollState = {
            scrollY: window.scrollY,
            host: currentHost,
            url: `${window.location.pathname}${window.location.search}`,
            timestamp: Date.now(),
            feedType
          };

          try {
            sessionStorage.setItem(WAVES_FEED_SCROLL_STORAGE_KEY, JSON.stringify(scrollState));
          } catch (err) {
            // Ignore storage errors
          }
        }

        router.push(wavePath);
      }
    },
    [currentHost, feedType, interactable, router, wavePath]
  );

  const hasTextSelection = useCallback(() => {
    if (typeof window === "undefined") {
      return false;
    }

    const selection = window.getSelection();

    if (!selection || selection.type !== "Range" || selection.toString().trim().length === 0) {
      return false;
    }

    const rootEl = rootRef.current;

    if (!rootEl) {
      return false;
    }

    const containsNode = (node: Node | null) => {
      if (!node) {
        return false;
      }

      const target = node.nodeType === Node.TEXT_NODE ? node.parentElement ?? node : node;

      return target ? rootEl.contains(target) : false;
    };

    return containsNode(selection.anchorNode) || containsNode(selection.focusNode);
  }, [rootRef]);

  const onClick = useCallback(
    (e: React.MouseEvent) => {
      if (!interactable || e.defaultPrevented) {
        return;
      }

      if (isFromInteractiveElement(e.target) || hasTextSelection()) {
        return;
      }

      if (e.metaKey || e.ctrlKey || e.shiftKey) {
        openWave(true);
        return;
      }

      openWave(false);
    },
    [hasTextSelection, interactable, isFromInteractiveElement, openWave]
  );

  const onAuxClick = useCallback(
    (e: React.MouseEvent) => {
      if (!interactable || e.defaultPrevented) {
        return;
      }

      if (e.button === 1 && !isFromInteractiveElement(e.target) && !hasTextSelection()) {
        e.preventDefault();
        openWave(true);
      }
    },
    [hasTextSelection, interactable, isFromInteractiveElement, openWave]
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (!interactable) {
        return;
      }

      if (isFromInteractiveElement(e.target)) {
        return;
      }

      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openWave(false);
      }
    },
    [interactable, isFromInteractiveElement, openWave]
  );

  const onArrowClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      openWave(e.button === 1 || e.metaKey || e.ctrlKey || e.shiftKey);
    },
    [openWave]
  );

  return (
    <div
      ref={rootRef}
      className={clsx(
        "waves-list-item reading-surface relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-dark-sky",
        "border-b border-[--border-color] last:border-b-0",
        isMuted && "grayscale opacity-50",
        interactable && "cursor-pointer",
        className
      )}
      style={style}
      role={interactable ? "link" : undefined}
      tabIndex={interactable ? 0 : -1}
      onClick={onClick}
      onAuxClick={onAuxClick}
      onKeyDown={onKeyDown}
      onAnimationEnd={onAnimationEnd}
    >
      {hasPromoted && (
        <div className="text-xs font-semibold uppercase rounded-br-lg px-1 rounded-tl-lg bg-blue-dark-sky text-white absolute top-[-1px] left-[-1px]">
          Promoted
        </div>
      )}
      <WavesListItemHeader
        entry={entry!}
        hasParent={false}
        pure={false}
        status={status}
        interactable={interactable}
        onViewFullThread={onArrowClick}
        now={now}
      />
      <div ref={contentRef} className="p-4">
        {isMuted ? (
          <div className="text-sm text-gray-600 dark:text-gray-400">
            {i18next.t("waves.muted-post")}
          </div>
        ) : (
          <WaveNsfwGate covered={nsfwCovered} onReveal={() => setNsfwRevealed(true)}>
            <PostContentRenderer
              value={entry?.body ?? ""}
              images={entry?.json_metadata?.image}
              renderOptions={{
                embedVideosDirectly: true,
                idScope: entry && `${entry.author}/${entry.permlink}`
              }}
              onTagClick={tagFilter ? handleTagClick : undefined}
            />
          </WaveNsfwGate>
        )}
      </div>
      {!isMuted && (
        <>
          {poll && (
            <div onClick={(e) => e.stopPropagation()} className="p-4">
              <PollWidget entry={entry} compact={true} poll={poll} isReadOnly={false} />
            </div>
          )}
          <WaveActions
            status={status}
            entry={shownEntry}
            onEntryView={() => onExpandReplies?.()}
            hasParent={false}
            pure={false}
            onEdit={() => setShowEditModal(true)}
            commentsSlot={commentSlot}
          />

          <Modal centered={true} show={showEditModal} onHide={() => setShowEditModal(false)}>
            <ModalHeader closeButton={true}>{i18next.t("waves.edit-wave")}</ModalHeader>
            <WaveForm entry={entry} onSuccess={() => setShowEditModal(false)} />
          </Modal>
        </>
      )}
    </div>
  );
});
