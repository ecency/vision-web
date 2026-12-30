"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import isEqual from "react-fast-compare";
import { useDebounce, useLatest } from "react-use";
import { useSaveDraftApi } from "../_api";
import type { SaveDraftOptions } from "../_api/use-save-draft";
import { useDraftTabCoordinator } from "./use-draft-tab-coordinator";
import { useActiveUsername } from "@/core/hooks/use-active-username";
import type { BeneficiaryRoute } from "@/entities";
import { authorsRows } from "../_utils/community-share";
import { SUPPORT_ECENCY_ACCOUNT } from "@/features/support-ecency/use-support-ecency";
import {
  AUTOSAVE_DEBOUNCE_MS,
  AUTOSAVE_MIN_INTERVAL_MS,
  AUTOSAVE_FAIL_THRESHOLD,
  AUTOSAVE_COOLDOWN_MS,
  AUTOSAVE_MAX_TRIES,
  AUTOSAVE_LATE_MS,
  AUTOSAVE_AWAKE_MS
} from "./autosave-policy";

/**
 * Raised when the post an action belonged to has been cleared away - whether
 * that is noticed before the write goes out or after it comes back. Both cases
 * must REJECT rather than resolve: callers navigate on a fulfilled flush and do
 * not inspect the payload, so a "successful" no-op would still send them to the
 * previous draft and pull it over the composer.
 */
export const STALE_DRAFT_ACTION = "[Draft] The post this action belonged to is gone";

interface Options {
  /**
   * Draft being written to. Undefined on the new-post route until the first
   * save creates one, after which the created id is used for every later save.
   */
  draftId?: string;
  /** Whether autosave may run at all: signed in, on the edit step, has content. */
  enabled: boolean;
  /**
   * Whether the snapshot holds the draft of `draftId` as it is stored. What it is then is not saved
   * back: another tab, or a failed read, may have left this one with an older copy.
   */
  isLoaded?: boolean;
  /**
   * Holds the automatic saves back while the body is not fit to store yet, i.e. a
   * pasted image is still uploading. The body changes when it lands, which arms the
   * next save. A flush is not held here: the save itself refuses such a body.
   */
  paused?: boolean;
  /** Whether the last edits are saved when the page is left: also where it does not save by itself. */
  savesOnLeave?: boolean;
  /**
   * Everything that has to be persisted. Must be referentially stable while
   * unchanged (build it with useMemo) - it drives the debounce.
   */
  snapshot: Record<string, unknown>;
  /**
   * Changes whenever the composer is emptied to start something else - Clear,
   * applying a template, or finishing a publish. The draft this engine has been
   * writing to belongs to the *previous* post, so the binding must be dropped:
   * keeping it made the next post overwrite the previous post's draft, and left
   * an "auto-saved HH:MM / Open draft" strip on screen pointing at a draft the
   * composer no longer holds - so flushing it wrote an empty post over it.
   */
  resetKey?: number;
}

/**
 * Shared autosave engine for the publish composer and the draft editor, which
 * previously carried two near-identical copies of this logic and therefore two
 * copies of every bug in it.
 */
export function useDraftAutosave({
  draftId,
  enabled,
  isLoaded = enabled,
  paused,
  savesOnLeave = enabled,
  snapshot,
  resetKey
}: Options) {
  // A draft belongs to the account that created it. Switching accounts with the
  // composer open drops the binding exactly as a clear does (#2102): the next
  // account creates its own draft, and a save still on the wire for the previous
  // account can neither bind this composer nor report itself as saved.
  const username = useActiveUsername();
  const bindingKey = `${resetKey ?? ""}|${username ?? ""}`;
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [createdDraftId, setCreatedDraftId] = useState<string>();

  const effectiveDraftId = draftId ?? createdDraftId;

  const { mutateAsync: saveToDraft } = useSaveDraftApi(effectiveDraftId);
  const {
    isActiveTab,
    isOutdated,
    isBehind,
    keepThisVersion: keepThisTab,
    recordLoad,
    recordSave,
    recordAnswer
  } = useDraftTabCoordinator(effectiveDraftId);
  const { title, content, reward, poll, location } = snapshot;
  const tags = (snapshot.tags ?? []) as string[];
  const beneficiaries = (snapshot.beneficiaries ?? []) as BeneficiaryRoute[];
  // What tells two versions of a draft apart: what its author wrote and chose. The page adds the
  // shares of the community and of Ecency itself. A draft does not keep blanks at its ends.
  const versionText = JSON.stringify([
    `${title ?? ""}`.trim(),
    `${content ?? ""}`.trim(),
    tags,
    authorsRows(beneficiaries, tags[0])
      .filter(({ account }) => account !== SUPPORT_ECENCY_ACCOUNT)
      .map(({ account, weight }) => [account, weight])
      // The row of a community may move to the end
      .sort(([a], [b]) => (a < b ? -1 : 1)),
    reward ?? "default",
    poll ?? null,
    location ?? null,
    snapshot.shownThumbnail ?? "",
    snapshot.authorDescription ?? ""
  ]);
  const versionTextRef = useLatest(versionText);

  const prevSnapshotRef = useRef<unknown>(null);
  // How often the author chose this tab's text: a save that was on its way then does not count.
  const keptRef = useRef(0);
  const lastAttemptAtRef = useRef<number>(0);
  const consecutiveFailsRef = useRef<number>(0);
  // What the last failed try sent, and how often that was tried.
  const failedSnapshotRef = useRef<unknown>(null);
  const failedTriesRef = useRef<number>(0);
  const cooldownUntilRef = useRef<number>(0);
  const isMountedRef = useRef(true);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptRef = useRef<() => void>(() => {});
  const inFlightRef = useRef<Promise<string | undefined> | null>(null);
  // Mirrors createdDraftId, but updated synchronously the moment a create
  // returns so a queued write behind it targets the new draft rather than
  // creating another. The state copy exists only to drive re-renders.
  const createdDraftIdRef = useRef<string | undefined>(undefined);
  const bindingKeyRef = useRef(bindingKey);
  // Bumped by every reset. Each write captures it and abandons itself if it no
  // longer matches, so work belonging to a post that has been cleared away can
  // neither be sent nor write its result back.
  const generationRef = useRef(0);
  // Assigned during render, so it always holds the newest binding - unlike
  // bindingKeyRef, which the effect below updates a commit later. Callbacks
  // capture the binding of the render that produced them and compare against
  // this, which is what makes a *retained* callback detectable.
  // Counted, not compared by value: Alice -> Bob -> Alice brings the same key back,
  // and a flush Alice's first composer handed out must stay stale.
  const bindingEpochRef = useRef(0);
  const seenBindingKeyRef = useRef(bindingKey);
  if (seenBindingKeyRef.current !== bindingKey) {
    seenBindingKeyRef.current = bindingKey;
    bindingEpochRef.current += 1;
  }
  const bindingEpoch = bindingEpochRef.current;

  /**
   * The only path that writes this draft. Every caller queues behind whatever
   * is already on the wire, because responses are not guaranteed to come back
   * in the order they were sent: a slow earlier request landing after a newer
   * one would overwrite the newer content on the server and in the drafts
   * cache.
   *
   * This has to be shared rather than per-caller. Autosave used to be the only
   * writer and guarded itself with a boolean, which stopped guarding anything
   * the moment a second entry point (the Open draft flush) opened its own
   * mutation alongside it.
   */
  const save = useCallback(
    async (options?: SaveDraftOptions) => {
      const generation = generationRef.current;
      // inFlightRef only serialises this tab. Ordering *between* tabs is the
      // draft lock's job, so every write has to respect it - a write that skips
      // the lock can overwrite whatever the tab holding it just stored.
      if (!isActiveTab) {
        throw new Error("[Draft] Another tab is editing this draft");
      }

      const previous = inFlightRef.current;

      const run = (async () => {
        if (previous) {
          // Only the ordering matters here, not whether it succeeded.
          await previous.catch(() => undefined);
        }

        // The post this write was queued for has been cleared away. It must not
        // be sent: saveToDraft reads publish state at call time, so it would
        // write whatever is in the composer *now* into the old post's draft.
        if (generationRef.current !== generation) {
          return undefined;
        }

        // Resolved *after* the queue drains, never at call time. If the write
        // we just waited on was the create, it produced the id a moment ago and
        // React has not re-rendered yet - reading the hook-level id here would
        // still see undefined and create a second draft.
        const targetDraftId = draftId ?? createdDraftIdRef.current;

        // The tab may have been left meanwhile, and another one may have gone on with the draft.
        if (targetDraftId && isBehind(targetDraftId)) {
          throw new Error("[Draft] Another tab saved this draft since");
        }

        // What is sent is what the composer holds now, after the wait.
        const sentText = versionTextRef.current;
        // Before the answer: a tab that closes meanwhile could not tell the others any more.
        const forgetSave = targetDraftId && recordSave(targetDraftId, sentText, false);
        const id = await saveToDraft({
          showToast: false,
          redirect: false,
          draftId: targetDraftId,
          ...options
        }).catch((e) => {
          // Refused. Without an answer the server may have stored it all the same.
          const { status } = e as { status?: number };
          if (forgetSave && status && status >= 400 && status < 500) forgetSave();
          throw e;
        });
        // And after it: a tab that loaded the draft meanwhile may have the text from before.
        const savedDraftId = id ?? targetDraftId;
        if (savedDraftId) recordAnswer(savedDraftId, sentText);

        // A reset landed while this was on the wire. Writing the id back now
        // would resurrect a binding to a post that no longer exists here, and
        // the next post would be saved straight over that post's draft - the
        // exact loss the reset exists to prevent.
        if (generationRef.current !== generation) {
          return undefined;
        }

        // Synchronously, so the next queued write sees it without a render.
        if (id) {
          createdDraftIdRef.current = id;
        }

        return id;
      })();

      inFlightRef.current = run;

      try {
        return await run;
      } finally {
        if (inFlightRef.current === run) {
          inFlightRef.current = null;
        }
      }
    },
    [draftId, isActiveTab, isBehind, recordAnswer, recordSave, saveToDraft, versionTextRef]
  );

  const scheduleRetry = useCallback((delay: number) => {
    // One pending retry is enough: it re-reads the newest snapshot when it runs. None for a
    // page that was left while its save was on the wire: it would write its old text later.
    if (retryTimerRef.current || !isMountedRef.current) {
      return;
    }

    const run = () => {
      retryTimerRef.current = null;
      attemptRef.current();
    };
    const dueAt = Date.now() + delay;
    retryTimerRef.current = setTimeout(() => {
      // Once only: in the background every timer is late.
      if (Date.now() - dueAt > AUTOSAVE_LATE_MS) {
        retryTimerRef.current = setTimeout(run, AUTOSAVE_AWAKE_MS);
      } else {
        run();
      }
    }, delay);
  }, []);

  const attempt = useCallback(async () => {
    if (!enabled || paused) return;
    // Only the tab holding the lock may write, or two tabs would race.
    if (!isActiveTab) return;

    const now = Date.now();
    // Circuit breaker: too many consecutive failures backs us off so a broken
    // server (e.g. /private-api/drafts-add returning 406) can't be hammered
    // every debounce window.
    if (now < cooldownUntilRef.current) {
      scheduleRetry(cooldownUntilRef.current - now);
      return;
    }

    if (isEqual(prevSnapshotRef.current, snapshot)) return;

    const sinceLastAttempt = now - lastAttemptAtRef.current;

    // A write is already on the wire. Autosave defers rather than queueing:
    // whatever is in flight is at most a minute old, and the retry re-reads the
    // newest content anyway. A user-initiated flush queues instead - see below.
    if (inFlightRef.current) {
      scheduleRetry(Math.max(AUTOSAVE_MIN_INTERVAL_MS - sinceLastAttempt, 1_000));
      return;
    }

    if (sinceLastAttempt < AUTOSAVE_MIN_INTERVAL_MS) {
      // Defer, never drop. This used to `return` outright, which discarded the
      // save entirely: the next attempt could only come from a *further* edit
      // followed by another full debounce window, so someone who stopped
      // typing right after a throttled change never got that work persisted at
      // all. Re-arm for the remainder of the window instead.
      scheduleRetry(AUTOSAVE_MIN_INTERVAL_MS - sinceLastAttempt);
      return;
    }

    lastAttemptAtRef.current = now;
    const generation = generationRef.current;
    const kept = keptRef.current;

    try {
      const id = await save({ isRetry: consecutiveFailsRef.current > 0 });

      // Cleared while this was in flight: the snapshot and the saved time both
      // describe a post the composer no longer holds.
      if (generationRef.current !== generation) {
        return;
      }

      // Only a create returns an id; updates resolve undefined.
      if (id) {
        setCreatedDraftId(id);
      }
      setLastSaved(new Date());
      if (kept === keptRef.current) prevSnapshotRef.current = snapshot;
      consecutiveFailsRef.current = 0;
    } catch {
      if (generationRef.current !== generation) {
        return;
      }

      consecutiveFailsRef.current += 1;
      const isBackedOff = consecutiveFailsRef.current >= AUTOSAVE_FAIL_THRESHOLD;
      if (isBackedOff) {
        cooldownUntilRef.current = Date.now() + AUTOSAVE_COOLDOWN_MS;
      }
      // Tried again without another edit: this may have been the last one.
      if (!isEqual(failedSnapshotRef.current, snapshot)) failedTriesRef.current = 0;
      failedSnapshotRef.current = snapshot;
      failedTriesRef.current += 1;
      if (failedTriesRef.current < AUTOSAVE_MAX_TRIES) {
        scheduleRetry(isBackedOff ? AUTOSAVE_COOLDOWN_MS : AUTOSAVE_MIN_INTERVAL_MS);
      }
    }
  }, [enabled, paused, isActiveTab, save, scheduleRetry, snapshot]);

  /**
   * Write the current content now, queued behind any autosave already on the
   * wire, and let the caller await the result. Both user-initiated writes go
   * through this: the Save draft button and the Open draft action.
   *
   * Open draft needs it because `/publish/drafts/[id]` refills publish state
   * from the server copy, so that copy has to include everything typed since
   * the last autosave. Save draft needs it because a manual save racing an
   * autosave could otherwise be overwritten by the older response - and, before
   * the first autosave has returned an id, both would take the create path and
   * produce two drafts.
   *
   * Errors propagate. A caller that is about to navigate needs to know the
   * flush did not land, and so does a button showing a success toast.
   */
  const flush = useCallback(
    async (options?: SaveDraftOptions) => {
      // Bound to the render that produced this callback, not to the moment it
      // runs. A caller can hold a flush across an await - useOpenAutosavedDraft
      // holds one while it waits for image uploads - and a Clear or a template
      // applied during that wait would otherwise have it read the *new*
      // generation and sail through the stale-work guard, after which the
      // caller navigates to the previous draft over the new composer state.
      // Rejecting keeps the caller's existing catch effective.
      if (bindingEpochRef.current !== bindingEpoch) {
        throw new Error(STALE_DRAFT_ACTION);
      }

      // Same gate autosave applies. Without it a caller could write an empty
      // post over a real draft - which is exactly what Open draft did after the
      // composer had been cleared, since it stayed bound to the old draft.
      if (!enabled) {
        throw new Error("[Draft] Nothing worth saving");
      }

      const generation = generationRef.current;
      let kept = keptRef.current;
      let id = await save(options);
      // The author chose this text while it was on its way. The caller may leave the page next.
      while (generationRef.current === generation && kept !== keptRef.current) {
        kept = keptRef.current;
        id = (await save({ ...options, showToast: false })) ?? id;
      }

      // Cleared while this write was on the wire. Resolving here would look
      // like success to a caller that navigates on any fulfilled flush.
      if (generationRef.current !== generation) {
        throw new Error(STALE_DRAFT_ACTION);
      }

      if (id) {
        setCreatedDraftId(id);
      }
      setLastSaved(new Date());
      prevSnapshotRef.current = snapshot;
      consecutiveFailsRef.current = 0;

      // `created` matters to the caller because useSaveDraftApi only redirects
      // from its create branch. A manual save that queued behind an autosave
      // which already created the draft takes the *update* path, so its
      // redirect option is ignored and the caller has to navigate itself.
      return {
        draftId: id ?? draftId ?? createdDraftIdRef.current,
        created: !!id
      };
    },
    [draftId, enabled, bindingEpoch, save, snapshot]
  );

  // Drop everything tied to the post that was just cleared away. Without this
  // the engine keeps writing the *next* post into the previous post's draft.
  useEffect(() => {
    if (bindingKeyRef.current === bindingKey) {
      return;
    }

    bindingKeyRef.current = bindingKey;
    generationRef.current += 1;
    createdDraftIdRef.current = undefined;
    prevSnapshotRef.current = null;
    lastAttemptAtRef.current = 0;
    // The failure breaker belongs to the binding that tripped it, and so does a
    // retry armed for it: it would write the previous binding's edit.
    consecutiveFailsRef.current = 0;
    cooldownUntilRef.current = 0;
    failedSnapshotRef.current = null;
    failedTriesRef.current = 0;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setCreatedDraftId(undefined);
    setLastSaved(null);
  }, [bindingKey]);

  // Keep the retry timer pointed at the newest closure, so a deferred save
  // writes the latest content rather than whatever was current when it was
  // scheduled.
  attemptRef.current = attempt;

  // bindingKey too: after a clear or an account switch the composer may hold the
  // same content, and it still has to reach the new binding's own draft. Not on the
  // draft editor route, whose id comes from the route: untouched content there must
  // not be written into that draft under another account on its own (#2105).
  // A debounce armed under the previous binding does not fire into the next one:
  // on the route an edit typed just before an account switch would otherwise be
  // written into the route's draft under the next account (#2105).
  const debounceDeps = [snapshot, enabled, isActiveTab, draftId ? undefined : bindingKey];
  const armedEpochRef = useRef(bindingEpoch);
  const armedAtRef = useRef(0);
  useEffect(() => {
    armedEpochRef.current = bindingEpoch;
    armedAtRef.current = Date.now();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, debounceDeps);
  useDebounce(
    () => {
      if (armedEpochRef.current !== bindingEpochRef.current) return;
      if (Date.now() - armedAtRef.current > AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_LATE_MS) {
        // A retry that is pending counted its time without the sleep.
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
        scheduleRetry(AUTOSAVE_AWAKE_MS);
      } else {
        attemptRef.current();
      }
    },
    AUTOSAVE_DEBOUNCE_MS,
    debounceDeps
  );

  // The draft of the route arrived. The page then fills in what the draft lacks (a description, a
  // thumbnail, the posts it links to): no edit, as long as nobody touched the page.
  const loadedTextRef = useRef<string>(undefined);
  const isTouchedRef = useRef(false);
  useEffect(() => {
    if (!draftId || !isLoaded) return;
    if (loadedTextRef.current === undefined) {
      loadedTextRef.current = versionText;
      isTouchedRef.current = false;
      recordLoad(versionText);
    } else if (isTouchedRef.current || loadedTextRef.current !== versionText) {
      return;
    }
    prevSnapshotRef.current = snapshot;
  }, [draftId, isLoaded, recordLoad, snapshot, versionText]);
  useEffect(() => {
    const events = ["pointerdown", "click", "keydown", "beforeinput", "drop"];
    const touch = () => void (isTouchedRef.current = true);
    events.forEach((name) => window.addEventListener(name, touch, true));
    return () => events.forEach((name) => window.removeEventListener(name, touch, true));
  }, []);

  // Saved even if this tab had saved that same text before: another one replaced it since.
  const keepThisVersion = useCallback(() => {
    prevSnapshotRef.current = null;
    keptRef.current += 1;
    keepThisTab();
  }, [keepThisTab]);

  // The page of a stored draft is left: nothing of it is kept, so its last edits go out now.
  const saveOnLeave = () => {
    const isSaved = isEqual(prevSnapshotRef.current, snapshot);
    if (!draftId || !savesOnLeave || paused || !isActiveTab || isSaved) return;
    save().catch(() => undefined);
  };
  const saveOnLeaveRef = useLatest(saveOnLeave);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      saveOnLeaveRef.current();
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [saveOnLeaveRef]);

  return {
    lastSaved,
    isActiveTab,
    isOutdated,
    keepThisVersion,
    draftId: effectiveDraftId,
    flush
  };
}
