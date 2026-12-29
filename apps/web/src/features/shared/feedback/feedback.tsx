"use client";

import { FeedbackMessage } from "./feedback-message";
import { clearErrorFeedbackContext, FeedbackObject, settleFeedback } from "./feedback-events";
import { useMountTransition } from "@/core/hooks";
import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useMount, useSet, useUnmount } from "react-use";
interface FeedbackItemProps {
  feedback: FeedbackObject;
  live: boolean;
  onClose: () => void;
  onExited: () => void;
}

// Each toast owns its exit transition: `live` turns false when the toast is
// dismissed (close button or auto-expiry), the exit classes play for 150ms,
// then `mounted` flips false and the parent drops the item from the store.
function FeedbackItem({ feedback, live, onClose, onExited }: FeedbackItemProps) {
  const { mounted, open } = useMountTransition(live, 150);

  // Read onExited through a ref so the effect fires exactly once per
  // mounted→false transition — the parent recreates the lambda every render,
  // and a toast arriving during another's exit window would otherwise re-run
  // the effect and double-remove from the store.
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  useEffect(() => {
    if (!mounted) {
      onExitedRef.current();
    }
  }, [mounted]);

  if (!mounted) {
    return null;
  }

  return (
    <div
      className={clsx(
        // Entrance stays the pure CSS keyframe; the transition below only
        // becomes visible on exit (the keyframe overrides it while running).
        "feedback-item-enter transition-[opacity,transform] duration-150 motion-reduce:transition-none",
        open ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
      )}
    >
      <FeedbackMessage feedback={feedback} onClose={onClose} />
    </div>
  );
}

/** The mounted ones, the oldest first. Only that one shows a message: many pages have one of their
 * own next to the one of all pages. */
const mounted: object[] = [];

const show = (detail: FeedbackObject) =>
  window.dispatchEvent(new CustomEvent("ecency-feedback", { detail }));

// Feedback is mounted on every route, so its toast entrance must stay a pure
// CSS keyframe (see _index.scss) with zero JS on the global critical path.
// Exit is a 150ms fade + slide-down driven per-item by useMountTransition.
export function Feedback() {
  const [set, { add, remove }] = useSet(new Set<FeedbackObject>());
  const [closing, { add: markClosing, remove: unmarkClosing }] = useSet(new Set<string>());
  const queue = useMemo(() => Array.from(set), [set]);

  // What is on the screen and not closed, known at once and not only after the next render.
  const openRef = useRef(new Set<FeedbackObject>());
  const onFeedback = useCallback(
    (e: Event) => {
      if (mounted[0] !== openRef) return;
      const item = (e as CustomEvent).detail as FeedbackObject;
      openRef.current.add(item);
      add(item);
    },
    [add]
  );
  const close = useCallback(
    (item: FeedbackObject) => {
      openRef.current.delete(item);
      clearErrorFeedbackContext(item.id);
      markClosing(item.id);
    },
    [markClosing]
  );

  const onDismissRequest = useCallback(
    (e: Event) => {
      const id = (e as CustomEvent).detail as string;
      // closed from code: report the dismissal here, it never passes through the close button
      const item = Array.from(openRef.current).find((f) => f.id === id);
      if (item) {
        settleFeedback(item, false);
        close(item);
      }
    },
    [close]
  );

  useMount(() => {
    mounted.push(openRef);
    window.addEventListener("ecency-feedback", onFeedback);
    window.addEventListener("ecency-feedback-dismiss", onDismissRequest);
  });
  useUnmount(() => {
    mounted.splice(mounted.indexOf(openRef), 1);
    window.removeEventListener("ecency-feedback", onFeedback);
    window.removeEventListener("ecency-feedback-dismiss", onDismissRequest);
    // Its page is left, and what nobody has read yet goes on in the next one.
    openRef.current.forEach(show);
  });
  return (
    <div className="feedback-container">
      {queue.map((item) => (
        <FeedbackItem
          key={item.id}
          feedback={item}
          live={!closing.has(item.id)}
          onClose={() => close(item)}
          onExited={() => {
            remove(item);
            unmarkClosing(item.id);
          }}
        />
      ))}
    </div>
  );
}
