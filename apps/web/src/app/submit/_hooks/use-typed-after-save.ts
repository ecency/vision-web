"use client";

import { useCallback, useEffect, useRef } from "react";
import { useLatest } from "react-use";

interface Post {
  title: string;
  body: string;
}

const typed = new Map<string, Post>();

/**
 * The first save of a post moves it to the page of its draft, which starts from the text the save
 * had sent. The post stays writable meanwhile, so what was typed since goes along.
 *
 * Gives a function that takes the new draft; the text is read when this page ends.
 */
export function useTypedAfterSave(post: Post) {
  const latest = useLatest(post);
  const draftRef = useRef<(Post & { _id: string }) | undefined>(undefined);

  useEffect(
    () => () => {
      const draft = draftRef.current;
      const { title, body } = latest.current;
      // A draft is stored without blanks at its ends.
      const isSame = (a: string, b: string) => a.trim() === b.trim();
      if (draft && !(isSame(title, draft.title) && isSame(body, draft.body))) {
        typed.set(draft._id, { title, body });
      }
    },
    [latest]
  );

  return useCallback((draft: Post & { _id: string }) => void (draftRef.current = draft), []);
}

/** The draft with what was typed since it was stored. */
export function takeTypedAfterSave<T extends Post & { _id: string }>(draft: T): T {
  const post = typed.get(draft._id);
  typed.delete(draft._id);
  return post ? { ...draft, ...post } : draft;
}
