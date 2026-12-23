import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from "react";
import { Virtuoso, VirtuosoHandle } from "react-virtuoso";
import { MessageItem } from "./message-item";
import type { MattermostPost, MattermostUser } from "../mattermost-api";
import type { PostItem } from "./message-list";

const INITIAL_INDEX = 100000;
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
    member?: { user_id?: string; last_viewed_at?: number; mention_count?: number; msg_count?: number };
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
  setOpenReactionPostId: (postId: string | null | ((current: string | null) => string | null)) => void;
  deletingPostId: string | null;
  reactMutationPending: boolean;
  deleteMutationPending: boolean;
  canPin: boolean;
  pinMutationPending: boolean;

  // Virtualization callbacks
  /** What to do with new messages while the newest one is on screen. */
  followOutput: "smooth" | false;
  loadOlder: () => void;
  onAtBottomStateChange: (atBottom: boolean) => void;
  /** Also when all of them have been loaded. */
  hasOlderPages: boolean;
  isLoadingOlder: boolean;

  // Refs
  virtuosoRef: React.RefObject<VirtuosoHandle | null>;

  // Initial scroll
  initialScrollIndex?: number;
}

/** Keeps its room when it does not show, so that the messages below stay where they are. */
const LoadingOlderIndicator = memo(function LoadingOlderIndicator({ isShown }: { isShown: boolean }) {
  return (
    <div className={`flex justify-center py-4 ${isShown ? "" : "invisible"}`}>
      <div className="text-sm text-[--text-muted]">Loading older messages...</div>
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
  followOutput,
  loadOlder,
  onAtBottomStateChange,
  hasOlderPages,
  isLoadingOlder,
  virtuosoRef,
  initialScrollIndex
}: VirtualizedMessageListProps) {
  const screenRef = useRef({ middle: 0, isAtEnd: false });
  const firstItemIndex = useFirstItemIndex(groupedPosts, screenRef);

  // For as long as the first row is drawn: an older page can also land below it, between the messages around
  // a link and the newest ones, or add to the people who joined in that row.
  const [drawnStart, setDrawnStart] = useState<number>();
  const isAtStart = drawnStart === firstItemIndex;
  useEffect(() => {
    if (isAtStart) loadOlder();
  }, [isAtStart, loadOlder, groupedPosts]);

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
    () => hasOlderPages && <LoadingOlderIndicator isShown={isLoadingOlder} />,
    [hasOlderPages, isLoadingOlder]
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
      followOutput={followOutput}
      rangeChanged={({ startIndex, endIndex }) => {
        screenRef.current.middle = (startIndex + endIndex) / 2;
        setDrawnStart(startIndex === firstItemIndex ? startIndex : undefined);
      }}
      atBottomStateChange={(isAtEnd) => {
        screenRef.current.isAtEnd = isAtEnd;
        onAtBottomStateChange(isAtEnd);
      }}
      atBottomThreshold={200}
      overscan={400}
      itemContent={itemContent}
      components={{ Header }}
      style={{ height: "100%" }}
    />
  );
});

export type { VirtualizedMessageListProps };
