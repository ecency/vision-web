import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useDebounce, useUnmount } from "react-use";
import { useMattermostMarkChannelViewed, type MattermostPost } from "../mattermost-api";

/**
 * How long the newest message has to stay on screen. The list reports the bottom for a moment
 * on every opening, while it is still being laid out, and a link to an older message starts there.
 */
const SETTLE_MS = 1000;
/** While messages keep coming, the server is told at most this often that they are read. */
const TELL_INTERVAL_MS = 4000;

const onVisibilityChange = (onChange: () => void) => {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
};

interface Params {
  channelId: string;
  /** The messages came from the server in this visit. What an earlier one left has gaps. */
  isLoaded: boolean;
  /** New messages come in by themselves. */
  isLive: boolean;
  /** Oldest first. */
  posts: MattermostPost[];
  member?: { user_id?: string; last_viewed_at?: number };
  /** Undefined until the list has reported where it stands. */
  isAtBottom?: boolean;
}

/**
 * What the reader has not seen yet, and telling the server what they have. A channel is read
 * when its newest message is on screen in a visible tab: a message that arrives in the
 * background or below what they are looking at has to stay unread, here and on other devices.
 */
export function useChannelReadState({
  channelId,
  isLoaded,
  isLive,
  posts,
  member,
  isAtBottom
}: Params) {
  const { mutate: markViewed } = useMattermostMarkChannelViewed({ skipPosts: isLive });
  const isTabVisible = useSyncExternalStore(
    onVisibilityChange,
    () => document.visibilityState === "visible",
    () => false
  );
  const userId = member?.user_id;
  const lastViewedAt = member?.last_viewed_at ?? 0;
  const newestAt = posts.at(-1)?.create_at ?? 0;

  // Where the last visit ended, taken once: the "New" line stays there while they read on.
  // Null when nothing was unread then, or when there was no visit: with the whole history
  // "new" there is no line to draw, and the list opens at the newest message.
  const [lastVisitAt, setLastVisitAt] = useState<number | null>();
  // The list starts there. What an earlier visit left was shown until now, and they may have scrolled up in it.
  const [listKey, setListKey] = useState<number>();
  if (isLoaded && lastVisitAt === undefined) {
    const isUnread = newestAt > lastViewedAt && lastViewedAt > 0;
    setLastVisitAt(isUnread ? lastViewedAt : null);
    if (isUnread && isAtBottom !== false) setListKey(lastViewedAt);
  }
  const firstUnreadIndex = useMemo(
    () =>
      lastVisitAt == null
        ? -1
        : posts.findIndex((post) => post.create_at > lastVisitAt && post.user_id !== userId),
    [lastVisitAt, posts, userId]
  );

  const isNewestOnScreen = isLoaded && isTabVisible && (isAtBottom || !posts.length);
  const [isSettled, setIsSettled] = useState(false);
  // Each look away starts the second again.
  if (!isNewestOnScreen && isSettled) setIsSettled(false);
  useDebounce(() => setIsSettled(isNewestOnScreen), SETTLE_MS, [isNewestOnScreen]);
  const isReading = isNewestOnScreen && isSettled;

  // The newest message that has been read, -1 for none. An empty channel counts as read at 0: one
  // that was never viewed is treated differently in the unread counts.
  const [seenAt, setSeenAt] = useState(-1);
  useEffect(() => {
    if (isReading) setSeenAt((at) => Math.max(at, newestAt));
  }, [isReading, newestAt]);

  const unseenCount = useMemo(() => {
    const readAt = Math.max(lastViewedAt, seenAt);
    return posts.filter((post) => post.create_at > readAt && post.user_id !== userId).length;
  }, [lastViewedAt, posts, seenAt, userId]);

  const toldRef = useRef({ seenAt: -1, at: 0 });
  const tell = () => {
    toldRef.current = { seenAt, at: Date.now() };
    // Tried again when something changes, not in a loop.
    markViewed(channelId, { onError: () => (toldRef.current.seenAt = -1) });
  };
  useEffect(() => {
    if (seenAt <= toldRef.current.seenAt) return;
    // They turned away: now, since the server takes everything up to the request as read.
    if (!isReading) return tell();
    // Never below 0: a browser keeps 32 bits of a delay and turns a very negative one into days.
    const timer = setTimeout(tell, Math.max(0, toldRef.current.at + TELL_INTERVAL_MS - Date.now()));
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReading, seenAt]);
  useUnmount(() => {
    if (seenAt > toldRef.current.seenAt) tell();
  });

  return { firstUnreadIndex, unseenCount, listKey, seenAt };
}
