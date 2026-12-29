"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False on the server and while its page is taken over in the browser. Unlike with `useHydrated`, what
 * is opened from inside the site has it from its first pass on.
 */
export const useIsHydrated = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );
