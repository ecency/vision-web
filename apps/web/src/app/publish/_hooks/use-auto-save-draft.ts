"use client";

import { useMemo } from "react";
import { usePublishState } from "./use-publish-state";
import { useDraftAutosave } from "./use-draft-autosave";
import { hasDraftableContent } from "../_utils/content";
import { hasUnuploadedImage } from "../_utils/unuploaded-image";
import { useActiveAccount } from "@/core/hooks/use-active-account";

/**
 * Auto-saves an existing draft while it is being edited.
 */
export function useAutoSavePublishDraft(step: string, draftId?: string) {
  const { activeUser } = useActiveAccount();

  const {
    title,
    content,
    tags,
    beneficiaries,
    reward,
    metaDescription,
    authorDescription,
    selectedThumbnail,
    thumbnails,
    poll,
    location,
    clearGeneration
  } = usePublishState();

  // The one on top of the post, also before the page has picked it by itself.
  const shownThumbnail = selectedThumbnail || thumbnails[0];

  // Not the posts it links to: they follow the text and arrive later. A save takes them along.
  const snapshot = useMemo(
    () => ({
      title,
      content,
      tags,
      beneficiaries,
      reward,
      metaDescription,
      authorDescription,
      selectedThumbnail,
      shownThumbnail,
      poll,
      location
    }),
    [
      title,
      content,
      tags,
      beneficiaries,
      reward,
      metaDescription,
      authorDescription,
      selectedThumbnail,
      shownThumbnail,
      poll,
      location
    ]
  );

  const isWritable = !!activeUser?.username && hasDraftableContent(title, content);

  return useDraftAutosave({
    draftId,
    // Also when it has no text yet: the first text is an edit then.
    isLoaded: step !== "loading" && step !== "no-draft",
    // The active-user check is new here: without it every attempt threw
    // "[Draft] No active user" and counted towards the circuit breaker.
    enabled: step === "edit" && isWritable,
    // Tags, description and shares are set in the last step.
    savesOnLeave: (step === "edit" || step === "validation") && isWritable,
    paused: hasUnuploadedImage(content),
    snapshot,
    resetKey: clearGeneration
  });
}
