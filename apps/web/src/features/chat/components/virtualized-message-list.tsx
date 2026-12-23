import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from "react";
import i18next from "i18next";
import { Virtuoso, VirtuosoHandle } from "react-virtuoso";
import { MessageItem } from "./message-item";
import type { MattermostPost, MattermostUser } from "../mattermost-api";
import type { PostItem } from "./message-list";

const INITIAL_INDEX = 100000;
/** So near to its end the list counts as being there. Any row is at least twice as high. */
const END_PX = 12;
/** So many older pages are read without being asked for, where they do not come above the first row. */
const PAGES_AT_ONCE = 5;
const postsOf = (row: PostItem) => (row.type === "message" ? [row.post] : row.posts);

/**
 * The number of the first row. The list keeps what is on screen in place by these numbers, so the row in the
 * middle of the screen has to keep its own, whatever comes or goes above and below it.
 */
function useFirstItemIndex(
  rows: PostItem[],
  screenRef: RefObject<{ middle: number; isAtEnd: boolean }>
) {
  const [known, setKnown] = useState({ rows, first: INITIAL_INDEX });
  if (known.rows === rows) return known.first;
  // By message: people who joined are one row, whoever is the first of them.
  const places = new Map(
    rows.flatMap((row, place) => postsOf(row).map(({ id }) => [id, place] as const))
  );
  let first = INITIAL_INDEX;
  let nearest = Infinity;
  known.rows.forEach((row, index) => {
    const kept = postsOf(row).find(({ id }) => places.has(id));
    const distance = Math.abs(known.first + index - screenRef.current.middle);
    if (!kept || distance >= nearest) return;
    nearest = distance;
    first = known.first + index - places.get(kept.id)!;
  });
  // At the newest message the list stays at its end, with the new rows in the place of those that have gone.
  if (screenRef.current.isAtEnd) first = Math.min(first, known.first);
  setKnown({ rows, first });
  return first;
}

interface VirtualizedMessageListProps {
  groupedPosts: PostItem[];
  showUnreadDivider: boolean;
  firstUnreadIndex: number;
  expandedJoinGroups: Set<string>;
  setExpandedJoinGroups: React.Dispatch<React.SetStateAction<Set<string>>>;
  channelId: string;

  // User and channel data
  usersById: Record<string, MattermostUser>;
  channelData?: {
    member?: {
      user_id?: string;
      last_viewed_at?: number;
      mention_count?: number;
      msg_count?: number;
    };
    canModerate?: boolean;
    channel?: { type?: string; id?: string; name?: string; display_name?: string };
    community?: string | null;
    onlineUserIds?: string[];
  };
  activeUser?: { username: string };
  postsById: Map<string, MattermostPost>;
  parentPostById: Map<string, MattermostPost>;

  // Callbacks
  getDisplayName: (post: MattermostPost) => string;
  getUsername: (post: MattermostPost) => string | undefined;
  getDecodedDisplayMessage: (post: MattermostPost) => string;
  renderMessageContent: (content: string) => ReactNode;
  normalizeUsername: (username?: string | null) => string | undefined;
  startDirectMessage: (username: string) => void;
  openThread: (post: MattermostPost) => void;
  handleReply: (post: MattermostPost) => void;
  handleEdit: (post: MattermostPost) => void;
  handleDelete: (post: MattermostPost) => void;
  handlePinToggle: (postId: string, isPinned: boolean) => void;
  toggleReaction: (post: MattermostPost, emojiName: string, closePopover?: boolean) => void;

  // State
  openReactionPostId: string | null;
  setOpenReactionPostId: (
    postId: string | null | ((current: string | null) => string | null)
  ) => void;
  deletingPostId: string | null;
  reactMutationPending: boolean;
  deleteMutationPending: boolean;
  canPin: boolean;
  pinMutationPending: boolean;

  // Virtualization callbacks
  /** Whether a reader at the end of the list stays there when it gets longer. */
  isFollowing: boolean;
  loadOlder: () => void;
  onAtBottomStateChange: (atBottom: boolean) => void;
  pageCount: number;
  hasNextPage: boolean;
  isFetching: boolean;

  // Refs
  virtuosoRef: React.RefObject<VirtuosoHandle | null>;

  // Initial scroll
  initialScrollIndex?: number;
}

/** Keeps its room when it does not show, so that the messages below stay where they are. */
const OlderMessagesLine = memo(function OlderMessagesLine({
  isLoading,
  onLoadMore
}: {
  isLoading: boolean;
  onLoadMore?: () => void;
}) {
  return (
    <div className={`flex justify-center py-4 ${isLoading || onLoadMore ? "" : "invisible"}`}>
      {onLoadMore ? (
        <button
          type="button"
          onClick={onLoadMore}
          className="text-sm text-[--text-muted] hover:underline"
        >
          {i18next.t("g.load-more")}
        </button>
      ) : (
        <div className="text-sm text-[--text-muted]">Loading older messages...</div>
      )}
    </div>
  );
});

function JoinGroupItem({
  item,
  showUnreadDivider,
  firstUnreadIndex,
  expandedJoinGroups,
  setExpandedJoinGroups,
  getDecodedDisplayMessage
}: {
  item: Extract<PostItem, { type: "join-group" }>;
  showUnreadDivider: boolean;
  firstUnreadIndex: number;
  expandedJoinGroups: Set<string>;
  setExpandedJoinGroups: React.Dispatch<React.SetStateAction<Set<string>>>;
  getDecodedDisplayMessage: (post: MattermostPost) => string;
}) {
  const isExpanded = expandedJoinGroups.has(item.groupId);
  const firstUnreadInGroup = item.indices.find((i) => i === firstUnreadIndex);

  return (
    <div className="pb-2.5 space-y-3">
      {showUnreadDivider && firstUnreadInGroup !== undefined && (
        <div className="flex items-center gap-3 text-xs md:text-[11px] font-semibold uppercase tracking-wide text-[--text-muted]">
          <div className="flex-1 border-t border-[--border-color]" />
          <span>New</span>
          <div className="flex-1 border-t border-[--border-color]" />
        </div>
      )}
      <div className="w-full flex justify-center">
        <button
          type="button"
          onClick={() => {
            setExpandedJoinGroups((prev) => {
              const next = new Set(prev);
              if (next.has(item.groupId)) {
                next.delete(item.groupId);
              } else {
                next.add(item.groupId);
              }
              return next;
            });
          }}
          className="rounded bg-[--surface-color] px-4 py-2 text-base md:text-sm text-[--text-muted] text-center hover:bg-[--hover-color] transition-colors cursor-pointer"
        >
          {isExpanded ? (
            <div className="space-y-1">
              {item.posts.map((post) => {
                const message = getDecodedDisplayMessage(post);
                return <div key={post.id}>{message}</div>;
              })}
            </div>
          ) : (
            <span>{item.posts.length} people joined</span>
          )}
        </button>
      </div>
    </div>
  );
}

/**
 * Whether the list has measured all the rows it shows. Until then it still moves by itself. Brought to its end
 * too early it would take rows away, draw them again when that makes it shorter, and so on without end.
 */
const isMeasured = (scroller: HTMLElement) => {
  const rows = Array.from(scroller.querySelectorAll<HTMLElement>("[data-known-size]"));
  return (
    rows.length > 0 &&
    rows.every(
      (row) => Math.round(row.getBoundingClientRect().height) === Number(row.dataset.knownSize)
    )
  );
};

export const VirtualizedMessageList = memo(function VirtualizedMessageList({
  groupedPosts,
  showUnreadDivider,
  firstUnreadIndex,
  expandedJoinGroups,
  setExpandedJoinGroups,
  channelId,
  usersById,
  channelData,
  activeUser,
  postsById,
  parentPostById,
  getDisplayName,
  getUsername,
  getDecodedDisplayMessage,
  renderMessageContent,
  normalizeUsername,
  startDirectMessage,
  openThread,
  handleReply,
  handleEdit,
  handleDelete,
  handlePinToggle,
  toggleReaction,
  openReactionPostId,
  setOpenReactionPostId,
  deletingPostId,
  reactMutationPending,
  deleteMutationPending,
  canPin,
  pinMutationPending,
  isFollowing,
  loadOlder,
  onAtBottomStateChange,
  pageCount,
  hasNextPage,
  isFetching,
  virtuosoRef,
  initialScrollIndex
}: VirtualizedMessageListProps) {
  const scrollerRef = useRef<HTMLElement | null>(null);
  const setScroller = useCallback((scroller: HTMLElement | Window | null) => {
    scrollerRef.current = scroller as HTMLElement | null;
  }, []);
  /** Where the reader is. */
  const screenRef = useRef({ middle: 0, isAtEnd: initialScrollIndex === undefined });
  const firstItemIndex = useFirstItemIndex(groupedPosts, screenRef);
  // The list has opened where it should. From now on it is at its end only when the reader goes there.
  const [isOpened, setIsOpened] = useState(false);
  const staysAtEnd = isFollowing || isOpened;
  const hearOfPlace = (scroller: HTMLElement, isWheel?: boolean) => {
    if (!isMeasured(scroller)) return;
    const { scrollHeight, clientHeight, scrollTop } = scroller;
    screenRef.current.isAtEnd = scrollTop >= scrollHeight - clientHeight - END_PX;
    // One turn can take the reader from where it has opened to the end.
    if (isWheel || !screenRef.current.isAtEnd) setIsOpened(true);
  };

  // Not by the list's own followOutput: it misses the end when rows turn out higher or lower than expected.
  useEffect(() => {
    if (!staysAtEnd) return;
    const scroller = scrollerRef.current!;
    const stayAtEnd = () => {
      if (screenRef.current.isAtEnd && isMeasured(scroller))
        scroller.scrollTop = scroller.scrollHeight;
    };
    const rows = new MutationObserver(stayAtEnd);
    rows.observe(scroller, {
      childList: true,
      subtree: true,
      attributeFilter: ["style", "data-known-size"]
    });
    // Less room, such as when the text field gets higher.
    const room = new ResizeObserver(stayAtEnd);
    room.observe(scroller);
    return () => {
      rows.disconnect();
      room.disconnect();
    };
  }, [staysAtEnd]);

  // While the first row is drawn: an older page can also land below it, between the messages around a link
  // and the newest ones, or add to the people who joined in that row. Then some more, and only when asked.
  const [drawnStart, setDrawnStart] = useState<number>();
  const isAtStart = drawnStart === firstItemIndex;
  const [pagesBefore, setPagesBefore] = useState<number>();
  if (isAtStart !== (pagesBefore !== undefined)) setPagesBefore(isAtStart ? pageCount : undefined);
  const isPaused = pageCount - (pagesBefore ?? pageCount) >= PAGES_AT_ONCE;
  useEffect(() => {
    if (isAtStart && !isPaused) loadOlder();
  }, [isAtStart, isPaused, loadOlder, groupedPosts]);

  const itemContent = useCallback(
    (_virtualIndex: number, item: PostItem) => {
      if (item.type === "join-group") {
        return (
          <JoinGroupItem
            item={item}
            showUnreadDivider={showUnreadDivider}
            firstUnreadIndex={firstUnreadIndex}
            expandedJoinGroups={expandedJoinGroups}
            setExpandedJoinGroups={setExpandedJoinGroups}
            getDecodedDisplayMessage={getDecodedDisplayMessage}
          />
        );
      }

      const post = item.post;
      const index = item.index;
      const isGroupStart = item.isGroupStart;

      return (
        <div className="mx-auto max-w-4xl px-4">
          <MessageItem
            post={post}
            index={index}
            isGroupStart={isGroupStart}
            showUnreadDivider={showUnreadDivider}
            firstUnreadIndex={firstUnreadIndex}
            channelId={channelId}
            usersById={usersById}
            channelData={channelData}
            activeUser={activeUser}
            postsById={postsById}
            parentPostById={parentPostById}
            getDisplayName={getDisplayName}
            getUsername={getUsername}
            getDecodedDisplayMessage={getDecodedDisplayMessage}
            renderMessageContent={renderMessageContent}
            normalizeUsername={normalizeUsername}
            startDirectMessage={startDirectMessage}
            openThread={openThread}
            handleReply={handleReply}
            handleEdit={handleEdit}
            handleDelete={handleDelete}
            handlePinToggle={handlePinToggle}
            toggleReaction={toggleReaction}
            openReactionPostId={openReactionPostId}
            setOpenReactionPostId={setOpenReactionPostId}
            deletingPostId={deletingPostId}
            reactMutationPending={reactMutationPending}
            deleteMutationPending={deleteMutationPending}
            canPin={canPin}
            pinMutationPending={pinMutationPending}
          />
        </div>
      );
    },
    [
      showUnreadDivider,
      firstUnreadIndex,
      expandedJoinGroups,
      setExpandedJoinGroups,
      channelId,
      usersById,
      channelData,
      activeUser,
      postsById,
      parentPostById,
      getDisplayName,
      getUsername,
      getDecodedDisplayMessage,
      renderMessageContent,
      normalizeUsername,
      startDirectMessage,
      openThread,
      handleReply,
      handleEdit,
      handleDelete,
      handlePinToggle,
      toggleReaction,
      openReactionPostId,
      setOpenReactionPostId,
      deletingPostId,
      reactMutationPending,
      deleteMutationPending,
      canPin,
      pinMutationPending
    ]
  );

  const Header = useCallback(
    () =>
      (hasNextPage || pageCount > 1) && (
        <OlderMessagesLine
          // They are asked for when a read that is under way has ended.
          isLoading={isFetching && hasNextPage}
          onLoadMore={isPaused && hasNextPage ? () => setPagesBefore(pageCount) : undefined}
        />
      ),
    [hasNextPage, isFetching, isPaused, pageCount]
  );

  return (
    <Virtuoso
      ref={virtuosoRef}
      data={groupedPosts}
      firstItemIndex={firstItemIndex}
      // A data index (0..length-1), not offset by firstItemIndex.
      initialTopMostItemIndex={
        groupedPosts.length ? (initialScrollIndex ?? groupedPosts.length - 1) : undefined
      }
      rangeChanged={({ startIndex, endIndex }) => {
        screenRef.current.middle = (startIndex + endIndex) / 2;
        setDrawnStart(startIndex === firstItemIndex ? startIndex : undefined);
      }}
      atBottomThreshold={END_PX}
      atBottomStateChange={(isAtEnd) => {
        // Nothing else tells when there is nothing to scroll, or that the list was at its end only while it opened.
        if (isAtEnd || !staysAtEnd) screenRef.current.isAtEnd = isAtEnd;
        onAtBottomStateChange(isAtEnd);
      }}
      scrollerRef={setScroller}
      // Only this tells that the reader moves the list, which it also does by itself while it measures its
      // rows. The browser may have moved it already.
      onWheel={({ currentTarget, target, ctrlKey, deltaY }) => {
        // To zoom, or in a window that a message has opened.
        if (ctrlKey || !currentTarget.contains(target as Node)) return;
        hearOfPlace(currentTarget, true);
        if (deltaY < 0 && currentTarget.scrollTop > 0) screenRef.current.isAtEnd = false;
      }}
      onKeyDown={(event) => {
        // As the button does it: the browser stops short of the end when rows turn out higher on the way.
        const target = event.target as HTMLElement;
        if (event.key !== "End" || !event.currentTarget.contains(target)) return;
        if (target.closest("input, textarea, [contenteditable]")) return;
        event.preventDefault();
        virtuosoRef.current?.scrollToIndex({ index: "LAST", align: "end", behavior: "smooth" });
      }}
      onScroll={({ currentTarget }) => hearOfPlace(currentTarget)}
      overscan={400}
      itemContent={itemContent}
      components={{ Header }}
      style={{ height: "100%" }}
    />
  );
});

export type { VirtualizedMessageListProps };
