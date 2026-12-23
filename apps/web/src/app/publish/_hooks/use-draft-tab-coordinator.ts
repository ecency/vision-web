"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import * as ls from "@/utils/local-storage";

interface DraftTabState {
  tabId: string;
  lastHeartbeat: number;
}

interface DraftSave {
  tabId: string;
  at: number;
}

const HEARTBEAT_INTERVAL_MS = 3000; // Write heartbeat every 3 seconds
const STALE_THRESHOLD_MS = 10000; // Consider heartbeat stale after 10 seconds

// Which tab saved each draft last, for the newest drafts only.
const SAVES_KEY = "draft-tab-saves";
const MAX_SAVES = 30;

const readSaves = (): Record<string, DraftSave> => ls.get(SAVES_KEY) ?? {};

/**
 * Hook to coordinate multiple tabs editing the same draft.
 * Uses localStorage heartbeat pattern to determine which tab is "active".
 * Only the active tab should auto-save.
 *
 * A tab whose text is older than what another tab saved does not become active by itself when that
 * tab goes: it would put the old text back. It is `isOutdated` until its author decides.
 */
export function useDraftTabCoordinator(draftId: string | undefined) {
  const [isActiveTab, setIsActiveTab] = useState(true);
  const [isOutdated, setIsOutdated] = useState(false);
  const tabIdRef = useRef<string>(uuidv4());
  // Since when this tab holds the draft as it is stored.
  const loadedAtRef = useRef(0);
  const updateRef = useRef<() => void>(undefined);

  useEffect(() => {
    // No coordination needed if no draft ID
    if (!draftId) {
      setIsActiveTab(true);
      setIsOutdated(false);
      return;
    }

    const storageKey = `draft-tab-lock:${draftId}`;
    const tabId = tabIdRef.current;
    loadedAtRef.current = Date.now();

    // Whether this tab may write the draft; with `claim` it also says so to the others.
    const update = (claim: boolean) => {
      const lock: DraftTabState | null = ls.get(storageKey);
      const now = Date.now();
      // Nobody else holds it: it is ours, or the other tab closed or crashed.
      const isFree = !lock || lock.tabId === tabId || now - lock.lastHeartbeat > STALE_THRESHOLD_MS;
      const save = readSaves()[draftId];
      const isBehind = !!save && save.tabId !== tabId && save.at > loadedAtRef.current;

      setIsActiveTab(isFree && !isBehind);
      setIsOutdated(isFree && isBehind);
      if (claim && isFree && !isBehind) {
        ls.set(storageKey, { tabId, lastHeartbeat: now });
      }
    };
    updateRef.current = () => update(true);

    // Listen for storage events from other tabs
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key?.endsWith(storageKey) || e.key?.endsWith(SAVES_KEY)) {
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
      if (ls.get(storageKey)?.tabId === tabId) {
        ls.remove(storageKey);
      }
    };
  }, [draftId]);

  const recordSave = useCallback((savedDraftId: string) => {
    const save: DraftSave = { tabId: tabIdRef.current, at: Date.now() };
    const saves = Object.entries({ ...readSaves(), [savedDraftId]: save })
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, MAX_SAVES);
    ls.set(SAVES_KEY, Object.fromEntries(saves));
  }, []);

  /** The author wants this tab's text, not the newer one: from here on it is the current one. */
  const keepThisVersion = useCallback(() => {
    loadedAtRef.current = Date.now();
    updateRef.current?.();
  }, []);

  return { isActiveTab, isOutdated, keepThisVersion, recordSave };
}
