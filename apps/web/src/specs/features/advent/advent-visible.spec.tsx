import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { msToNextChange, useAdventVisible } from "@/features/advent/use-advent-visible";

const notFound = vi.hoisted(() => vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
}));
vi.mock("next/navigation", async () => ({ ...(await vi.importActual("next/navigation")), notFound }));
vi.mock("@/app/advent/_page", () => ({ AdventPage: () => null }));
vi.mock("@/features/metadata", () => ({ PagesMetadataGenerator: { getForPage: vi.fn() } }));

import Page from "@/app/advent/page";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Advent nav item and page by date", () => {
  it("shows the nav item at the moment 25 Nov starts, and waits for 27 Dec to hide it", () => {
    vi.setSystemTime(Date.UTC(2026, 10, 24, 23, 59, 30));
    const { result } = renderHook(() => useAdventVisible());
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(31_000));
    expect(result.current).toBe(true);
    // the next change is the hide moment, waited for directly
    expect(msToNextChange(Date.UTC(2026, 11, 26, 23, 59, 50))).toBe(10_000);
    expect(msToNextChange(Date.UTC(2026, 11, 27))).toBeNull();
  });

  it("hides the nav item at 27 Dec 00:00 UTC in a tab that stays open", () => {
    vi.setSystemTime(Date.UTC(2026, 11, 26, 23, 59, 50));
    const { result } = renderHook(() => useAdventVisible());
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(11_000));
    expect(result.current).toBe(false);
  });

  it("is a 404 before 25 November, and stays reachable by its link after the season", () => {
    vi.setSystemTime(Date.UTC(2026, 10, 24, 12));
    expect(() => Page()).toThrow("NEXT_NOT_FOUND");
    vi.setSystemTime(Date.UTC(2026, 10, 25, 0, 0, 1));
    expect(() => Page()).not.toThrow();
    vi.setSystemTime(Date.UTC(2026, 11, 26));
    expect(() => Page()).not.toThrow();
    vi.setSystemTime(Date.UTC(2027, 5, 1));
    expect(() => Page()).not.toThrow();
  });
});
