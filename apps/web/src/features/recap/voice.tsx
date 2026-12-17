"use client";

import i18next from "i18next";
import React, { createContext, ReactNode, useCallback, useContext } from "react";

/**
 * Who a recap speaks to. The owner reads "your year"; a visitor reads the
 * account's year in the third person. Keys with a visitor wording are listed
 * here, so a missing one falls back to the shared key rather than to nothing.
 */
export type RecapVoice = "owner" | "visitor";

const VISITOR_KEYS = new Set([
  "recap.intro-title",
  "recap.intro-text",
  "recap.writing-title",
  "recap.top-post",
  "recap.busiest",
  "recap.people-title",
  "recap.where-you-lived",
  "recap.persona-eyebrow",
  "recap.light-title",
  "recap.light-highlight",
  "recap.chapter-intro",
  "recap.chapter-writing",
  "recap.chapter-people",
  "recap.chapter-persona",
  "recap.share-title",
  "recap.chapter-year",
  ...["builder", "lens", "chronicler", "conversationalist", "wave_rider", "patron", "newcomer", "regular"].map(
    (p) => `recap.persona-${p}-text`
  )
]);

const VoiceContext = createContext<RecapVoice>("owner");

export function RecapVoiceProvider({ voice, children }: { voice: RecapVoice; children: ReactNode }) {
  return <VoiceContext.Provider value={voice}>{children}</VoiceContext.Provider>;
}

export function useRecapVoice(): RecapVoice {
  return useContext(VoiceContext);
}

export function recapT(voice: RecapVoice, key: string, options?: Record<string, unknown>): string {
  const k = voice === "visitor" && VISITOR_KEYS.has(key) ? `${key}-visitor` : key;
  return i18next.t(k, options) as string;
}

/** `t` in the recap's voice. */
export function useRecapT() {
  const voice = useRecapVoice();
  return useCallback((key: string, options?: Record<string, unknown>) => recapT(voice, key, options), [voice]);
}
