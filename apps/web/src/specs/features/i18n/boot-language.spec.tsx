import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  clearBootRemountPending,
  isBootRemountPending,
  markBootLanguageApplied,
  useBootLanguageKey
} from "@/features/i18n/boot-language";

/*
  ECENCY-NEXT-1FPX review: the page content re-mounts only for the one
  post-hydration boot language switch. Later switches (navbar, settings,
  ?lang= watcher) must keep the key, so unsaved edits survive and the
  watcher's mount/unmount restore cannot loop.
*/
describe("boot language key", () => {
  it("changes once for the boot switch and never again", () => {
    const { result } = renderHook(() => useBootLanguageKey());
    expect(result.current).toBe("");
    expect(isBootRemountPending()).toBe(false);
    act(() => markBootLanguageApplied("es-ES"));
    expect(result.current).toBe("es-ES");
    // Flagged until LanguageScope's post-commit effect clears it.
    expect(isBootRemountPending()).toBe(true);
    clearBootRemountPending();
    expect(isBootRemountPending()).toBe(false);
    act(() => markBootLanguageApplied("en-US"));
    expect(result.current).toBe("es-ES");
    expect(isBootRemountPending()).toBe(false);
  });
});
