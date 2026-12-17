"use client";

import { useSyncExternalStore } from "react";

/*
  The first client render must match the server's en-US HTML (ECENCY-NEXT-1FPX),
  so ClientInit applies the visitor's saved/detected language AFTER mount.
  i18next.t() is not reactive, so that one boot-time switch re-mounts the page
  content once. It is keyed on this value, which changes at most once per page
  load: later language switches (navbar, settings, the ?lang= watcher) must not
  re-mount, or they would discard unsaved page state and could re-trigger the
  watcher's own mount/unmount restore.
*/
let bootLang = "";
// True between markBootLanguageApplied() and the commit of the re-mount it
// causes (LanguageScope clears it in an effect, which React runs AFTER the
// unmount cleanups of the replaced subtree). Lets unmount cleanups tell the
// boot re-mount apart from really leaving the page.
let remountPending = false;
const listeners = new Set<() => void>();

export function markBootLanguageApplied(lang: string) {
  if (bootLang) return;
  bootLang = lang;
  remountPending = true;
  listeners.forEach((l) => l());
}

export function isBootRemountPending(): boolean {
  return remountPending;
}

export function clearBootRemountPending() {
  remountPending = false;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

const getSnapshot = () => bootLang;
const getServerSnapshot = () => "";

export function useBootLanguageKey(): string {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
