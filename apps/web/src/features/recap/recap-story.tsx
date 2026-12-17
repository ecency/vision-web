"use client";

import i18next from "i18next";
import React, { ReactNode, useCallback, useEffect, useState } from "react";

/**
 * Plays recap screens one at a time, full screen, like a story: a tap on the
 * right third goes on, on the left third goes back; arrow keys and Escape work
 * too. It does not advance by itself, so a reader takes each screen at their
 * own pace (and nothing moves for someone who asked for reduced motion).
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
  const [index, setIndex] = useState(0);
  const last = screens.length - 1;
  const next = useCallback(() => setIndex((i) => Math.min(i + 1, last)), [last]);
  const prev = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed inset-0 z-[1050] flex items-stretch justify-center bg-[#081c36]"
    >
      <div className="relative flex h-full w-full max-w-[480px] flex-col overflow-hidden bg-[#2d5aa0] px-6 pb-8 pt-4 text-white">
        <div className="flex gap-1" aria-hidden="true">
          {screens.map((_, i) => (
            <div key={i} className={`h-[3px] flex-1 rounded-sm ${i <= index ? "bg-white" : "bg-[#5d82bd]"}`} />
          ))}
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            aria-label={i18next.t("recap.close-story")}
            className="relative z-20 flex h-11 w-11 items-center justify-center border-0 bg-transparent text-white"
          >
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="relative flex-1 overflow-y-auto" aria-live="polite">
          {screens[index]}
        </div>
        {/* Tap zones above the content; links inside a screen stay reachable by keyboard. */}
        <button
          type="button"
          data-testid="recap-story-prev"
          aria-label={i18next.t("recap.story-prev")}
          onClick={prev}
          className="absolute bottom-0 left-0 top-16 z-10 w-1/3 border-0 bg-transparent"
        />
        <button
          type="button"
          data-testid="recap-story-next"
          aria-label={i18next.t("recap.story-next")}
          onClick={next}
          className="absolute bottom-0 right-0 top-16 z-10 w-1/3 border-0 bg-transparent"
        />
        <div className="relative z-0 pt-3 text-center text-xs text-[#c4d5ef]">
          {index + 1} / {screens.length}
        </div>
      </div>
    </div>
  );
}
