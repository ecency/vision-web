"use client";

import { useEffect, useRef } from "react";

function takeFocus(element: Element | null | undefined) {
  if (!(element instanceof HTMLElement) || element === document.body) return false;
  element.focus({ preventScroll: true });
  return document.activeElement === element;
}

/**
 * Moves the focus into a dialog that opens, unless a field in it has taken it, and back to where it
 * was when the dialog closes. It is not locked in: menus, confirmations, messages and the windows of
 * wallets and card checks are attached outside of the dialog that opens them.
 */
export function useDialogFocus(show: boolean, mounted: boolean) {
  const boxRef = useRef<HTMLDivElement>(null);

  // Before the content is there: a field with autoFocus takes the focus as it mounts.
  useEffect(() => {
    if (!show) return;
    const opener = document.activeElement;
    const dialogBehind = opener?.closest('[role="dialog"]');
    return () => {
      const focused = document.activeElement;
      const isElsewhere =
        focused && focused !== document.body && !boxRef.current?.contains(focused);
      // An editor that text was put into, or a dialog that is still open.
      if (isElsewhere) return;
      // The button may be disabled by now, while what it started is running.
      if (!takeFocus(opener)) takeFocus(dialogBehind);
    };
  }, [show]);

  useEffect(() => {
    const box = boxRef.current;
    if (show && mounted && !box?.contains(document.activeElement)) takeFocus(box);
  }, [show, mounted]);

  return boxRef;
}
