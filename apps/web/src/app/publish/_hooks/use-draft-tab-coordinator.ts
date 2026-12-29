"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import * as ls from "@/utils/local-storage";

interface DraftTabState {
  tabId: string;
  lastHeartbeat: number;
}

interface DraftSave {
  id: string;
  tabId: string;
  at: number;
  /** A fingerprint of what was saved. */
  text: string;
  /** Sent only, the server has not answered yet. */
  isPending?: boolean;
  /** An older save of another tab was answered later. It may be what the server has now. */
  isReplaced?: boolean;
}

const HEARTBEAT_INTERVAL_MS = 3000; // Write heartbeat every 3 seconds
const STALE_THRESHOLD_MS = 10000; // Consider heartbeat stale after 10 seconds

// Which tab saved each draft last, for the newest drafts only.
const SAVES_KEY = "draft-tab-saves";
const MAX_SAVES = 30;

// A save without an answer may still reach the server for so long.
const PENDING_MS = 60_000;

const readSaves = (): Record<string, DraftSave> => ls.get(SAVES_KEY) ?? {};
const writeSave = (draftId: string, save: DraftSave | undefined) => {
  const { [draftId]: _, ...others } = readSaves();
  const saves = Object.entries(save ? { ...others, [draftId]: save } : others)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, MAX_SAVES);
  ls.set(SAVES_KEY, Object.fromEntries(saves));
};

/** The author loads the draft as the server has it now: a save on its way does not count any more. */
export function settleSave(draftId: string) {
  const save = readSaves()[draftId];
  if (save) writeSave(draftId, { ...save, isPending: false });
}

// Stored without the prefix of `ls`: tabs left open since an older release look for it there.
const readLock = (key: string): DraftTabState | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
};
const writeLock = (key: string, lock: DraftTabState) => {
  try {
    localStorage.setItem(key, JSON.stringify(lock));
  } catch {}
};

const fingerprint = (text: string) => {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 33) ^ text.charCodeAt(i);
  }
  return `${text.length}:${hash >>> 0}`;
};

/**
 * Hook to coordinate multiple tabs editing the same draft.
 * Uses localStorage heartbeat pattern to determine which tab is "active".
 * Only the active tab should auto-save.
 *
 * When another tab saved a different text meanwhile, this one does not become active by itself once
 * that tab goes: it would put the old text back. It is `isOutdated` until its author decides.
 */
export function useDraftTabCoordinator(draftId: string | undefined) {
  const [isActiveTab, setIsActiveTab] = useState(true);
  const [isOutdated, setIsOutdated] = useState(false);
  // This tab has the text of the last save, and that has to be sent once more.
  const [isReplaced, setIsReplaced] = useState(false);
  const tabIdRef = useRef<string>(uuidv4());
  // The text of the draft this tab last loaded or saved, and the last save it knows of.
  const knownTextRef = useRef<string>(undefined);
  const knownSaveRef = useRef<string>(undefined);
  const updateRef = useRef<() => void>(undefined);

  /** Another tab saved a different text since this one loaded or saved the draft. */
  const isBehind = useCallback((id: string) => {
    const save = readSaves()[id];
    return (
      !!save &&
      save.tabId !== tabIdRef.current &&
      save.id !== knownSaveRef.current &&
      knownTextRef.current !== undefined &&
      save.text !== knownTextRef.current
    );
  }, []);

  useEffect(() => {
    // No coordination needed if no draft ID
    if (!draftId) {
      setIsActiveTab(true);
      setIsOutdated(false);
      setIsReplaced(false);
      return;
    }

    const storageKey = `draft-tab-lock:${draftId}`;
    const tabId = tabIdRef.current;
    // Stored before this tab loads the draft. One that is still on its way may arrive after that.
    const lastSave = readSaves()[draftId];
    const isOnItsWay = lastSave?.isPending && Math.abs(Date.now() - lastSave.at) < PENDING_MS;
    knownSaveRef.current = isOnItsWay ? undefined : lastSave?.id;

    // Whether this tab may write the draft; with `claim` it also says so to the others.
    const update = (claim: boolean) => {
      const lock = readLock(storageKey);
      const now = Date.now();
      // Nobody else holds it: it is ours, or the other tab closed or crashed.
      // Later than now: the clock was set back since.
      const isFree =
        !lock || lock.tabId === tabId || Math.abs(now - lock.lastHeartbeat) > STALE_THRESHOLD_MS;
      const isOld = isBehind(draftId);
      const save = readSaves()[draftId];

      setIsReplaced(!!save?.isReplaced && save.text === knownTextRef.current);
      setIsActiveTab(isFree && !isOld);
      setIsOutdated(isFree && isOld);
      if (claim && isFree && !isOld) {
        writeLock(storageKey, { tabId, lastHeartbeat: now });
      }
    };
    updateRef.current = () => update(true);

    // Listen for storage events from other tabs
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === storageKey || e.key?.endsWith(SAVES_KEY)) {
        update(false);
      }
    };

    // Handle page visibility changes
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        // Tab became visible, check if we should become active
        update(false);
      }
    };

    // Initial check and heartbeat with random jitter to prevent race conditions
    // when multiple tabs open simultaneously
    update(false);

    // Add random jitter (0-500ms) before first heartbeat write to reduce
    // likelihood of simultaneous writes from multiple tabs
    let interval: ReturnType<typeof setInterval> | undefined;
    const timeout = setTimeout(() => {
      update(true);
      // Set up heartbeat interval after initial write
      interval = setInterval(() => update(true), HEARTBEAT_INTERVAL_MS);
    }, Math.random() * 500);

    window.addEventListener("storage", handleStorageChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Cleanup on unmount
    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
      window.removeEventListener("storage", handleStorageChange);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      updateRef.current = undefined;

      // Clear our heartbeat from localStorage if we're the active tab
      // This prevents stale entries and allows other tabs to claim ownership
      if (readLock(storageKey)?.tabId === tabId) {
        localStorage.removeItem(storageKey);
      }
    };
  }, [draftId, isBehind]);

  /** The draft arrived in this tab with this text. */
  const recordLoad = useCallback((text: string) => {
    knownTextRef.current = fingerprint(text);
    updateRef.current?.();
  }, []);

  /**
   * This tab sends this text as the draft, and later: the server has it. Hands out how to take that
   * back when the server refused it.
   */
  const recordSave = useCallback((savedDraftId: string, text: string, isStored: boolean) => {
    const saveBefore = readSaves()[savedDraftId];
    const textBefore = knownTextRef.current;
    knownTextRef.current = fingerprint(text);
    const save: DraftSave = {
      id: uuidv4(),
      tabId: tabIdRef.current,
      at: Date.now(),
      text: knownTextRef.current,
      isPending: !isStored
    };
    writeSave(savedDraftId, save);
    return () => {
      if (readSaves()[savedDraftId]?.id !== save.id) return;
      knownTextRef.current = textBefore;
      writeSave(savedDraftId, saveBefore);
    };
  }, []);

  /**
   * The server answered. What another tab saved since stays the last save: that is the newer text. The
   * server may have stored the two the other way round, so a tab with that text sends it once more.
   */
  const recordAnswer = useCallback(
    (savedDraftId: string, text: string) => {
      if (!isBehind(savedDraftId)) recordSave(savedDraftId, text, true);
      else writeSave(savedDraftId, { ...readSaves()[savedDraftId], isReplaced: true });
    },
    [isBehind, recordSave]
  );

  /** The author wants this tab's text, not the one another tab saved. */
  const keepThisVersion = useCallback(() => {
    if (draftId) knownSaveRef.current = readSaves()[draftId]?.id;
    updateRef.current?.();
  }, [draftId]);

  return {
    isActiveTab,
    isOutdated,
    isReplaced,
    isBehind,
    keepThisVersion,
    recordLoad,
    recordSave,
    recordAnswer
  };
}
