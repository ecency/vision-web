"use client";

import { useCallback, useEffect, useRef } from "react";
import { useLatest } from "react-use";
import { withoutUploadLeftovers } from "@/app/publish/_utils/unuploaded-image";
import { descriptionToEdit } from "@/app/submit/_utils/description";

interface Post {
  title: string;
  body: string;
  /** Separated by spaces, as a draft has them */
  tags: string;
  /** Empty as long as the author has written none */
  description: string;
}
interface StoredDraft {
  _id: string;
  title: string;
  body: string;
  tags: string;
  meta?: { description?: string | null };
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
  const draftRef = useRef<StoredDraft | undefined>(undefined);

  useEffect(
    () => () => {
      const draft = draftRef.current;
      const { title, body, tags, description } = latest.current;
      // A draft is stored without blanks at its ends.
      const isSame = (a: string, b: string) => a.trim() === b.trim();
      const isStored =
        !draft ||
        (isSame(title, draft.title) &&
          isSame(body, draft.body) &&
          isSame(tags, draft.tags ?? "") &&
          description === descriptionToEdit(draft.meta?.description, draft.body));
      if (!isStored) {
        typed.set(draft._id, latest.current);
      }
    },
    [latest]
  );

  return useCallback((draft: StoredDraft) => void (draftRef.current = draft), []);
}

/**
 * The draft with what was typed since it was stored, without pictures that were never uploaded. An empty description is taken over too: the
 * stored one is the summary of the shorter text then, not words of the author.
 */
export function takeTypedAfterSave<T extends StoredDraft>(draft: T): T {
  const post = typed.get(draft._id);
  typed.delete(draft._id);
  const body = withoutUploadLeftovers((post ?? draft).body);
  if (!post) return { ...draft, body };
  const { title, tags, description } = post;
  return { ...draft, title, tags, body, meta: { ...draft.meta, description } };
}
