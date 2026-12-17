"use client";

import i18next from "i18next";
import React, { MouseEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"]), input, select, textarea';

/**
 * Plays recap screens one at a time, full screen, like a story. A tap on the
 * right third of a screen goes on and the left third goes back, unless the tap
 * lands on a link or a control, which then works as usual. Previous and Next
 * buttons, the arrow keys and Escape do the same for keyboards and readers.
 * Focus moves into the story when it opens, stays inside while it is open and
 * returns to where it was when it closes. It never advances by itself.
 */
export function RecapStory({
  screens,
  onClose,
  label
}: {
  screens: ReactNode[];
  onClose: () => void;
  label: string;
}) {
  const [chosen, setIndex] = useState(0);
  const last = screens.length - 1;
  // the screens can change under the story (the owner's rewards chapter goes
  // when the session does): stay on a screen that exists
  const index = Math.min(chosen, last);
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const next = useCallback(() => setIndex((i) => Math.min(Math.min(i, last) + 1, last)), [last]);
  const prev = useCallback(() => setIndex((i) => Math.max(Math.min(i, last) - 1, 0)), [last]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === "Escape") onClose();
      else if (e.key === "Tab" && dialog.current) {
        const items = Array.from(dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (items.length === 0) return;
        const first = items[0];
        const end = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          end.focus();
        } else if (!e.shiftKey && document.activeElement === end) {
          e.preventDefault();
          first.focus();
        } else if (!dialog.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, onClose]);

  const onTap = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("a, button, input, label, [role=switch]")) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    if (x > (box.width * 2) / 3) next();
    else if (x < box.width / 3) prev();
  };

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed inset-0 z-[1050] flex items-stretch justify-center bg-[#081c36]"
    >
      <div className="relative flex h-full w-full max-w-[480px] flex-col overflow-hidden bg-[#2d5aa0] px-6 pb-4 pt-4 text-white">
        <div className="flex gap-1" aria-hidden="true">
          {screens.map((_, i) => (
            <div key={i} className={`h-[3px] flex-1 rounded-sm ${i <= index ? "bg-white" : "bg-[#5d82bd]"}`} />
          ))}
        </div>
        <div className="flex justify-end">
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            aria-label={i18next.t("recap.close-story")}
            className="flex h-11 w-11 items-center justify-center border-0 bg-transparent text-white"
          >
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {/* A tap anywhere that is not a link or a control turns the page. */}
        {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
        <div className="flex-1 overflow-y-auto" aria-live="polite" onClick={onTap} data-testid="recap-story-screen">
          {screens[index]}
        </div>
        <div className="flex items-center justify-between pt-3">
          <button
            type="button"
            data-testid="recap-story-prev"
            aria-label={i18next.t("recap.story-prev")}
            onClick={prev}
            aria-disabled={index === 0}
            className="flex h-11 w-11 items-center justify-center rounded-full border-0 bg-[#081c36] text-white aria-disabled:opacity-40"
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <span className="text-xs text-[#c4d5ef]">
            {index + 1} / {screens.length}
          </span>
          <button
            type="button"
            data-testid="recap-story-next"
            aria-label={i18next.t("recap.story-next")}
            onClick={next}
            aria-disabled={index === last}
            className="flex h-11 w-11 items-center justify-center rounded-full border-0 bg-[#081c36] text-white aria-disabled:opacity-40"
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
