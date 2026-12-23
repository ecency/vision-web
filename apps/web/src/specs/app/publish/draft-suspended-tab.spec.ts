import { act, renderHook } from "@testing-library/react";
import { useMemo } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/app/publish/_api", () => ({ useSaveDraftApi: () => ({ mutateAsync: save }) }));
vi.mock("@/core/hooks/use-active-username", () => ({ useActiveUsername: () => "alice" }));

const { useDraftAutosave } = await import("@/app/publish/_hooks/use-draft-autosave");

const advance = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += 500) {
    await act(async () => void (await vi.advanceTimersByTimeAsync(500)));
  }
};

beforeEach(() => {
  vi.useFakeTimers();
  save.mockReset();
  save.mockResolvedValue(undefined);
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

/** The system suspends the tab: the clock goes on, its timers come due `left` ms after it wakes. */
async function suspendWithUnsavedWords(typedFor: number, left: number) {
  const { result, rerender } = renderHook(
    ({ content }: { content: string }) => {
      const snapshot = useMemo(() => ({ content }), [content]);
      return useDraftAutosave({ draftId: "d1", enabled: true, snapshot });
    },
    { initialProps: { content: "old" } }
  );
  rerender({ content: "old and more" });
  await advance(12_000);
  rerender({ content: "old and more words" });
  await advance(typedFor);
  save.mockClear();
  vi.setSystemTime(Date.now() + 120_000);
  await advance(left);
  return { result, rerender };
}
const MOMENTS: [string, number, number][] = [
  ["just typed", 1000, 9000],
  ["waiting for its turn", 11_000, 47_000]
];

it.each(MOMENTS)(
  "a suspended tab hears of the others before it saves (%s)",
  async (_, typed, left) => {
    const { result } = await suspendWithUnsavedWords(typed, left);
    // What another tab wrote meanwhile arrives after the timers that came due.
    const theirs = { id: "s", tabId: "other", at: Date.now() - 60_000, text: "9:9" };
    localStorage.setItem("ecency_draft-tab-saves", JSON.stringify({ d1: theirs }));
    const key = "ecency_draft-tab-saves";
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key })));
    await advance(5000);
    expect(save).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ isActiveTab: false, isOutdated: true });
  }
);

it.each(MOMENTS)("and saves its words when nobody else wrote (%s)", async (_, typed, left) => {
  await suspendWithUnsavedWords(typed, left);
  await advance(5000);
  expect(save).toHaveBeenCalledTimes(1);
});

// After a save the next one has its turn a minute later. Asleep in between, that turn is long over.
it("does not wait for the rest of a turn that came due while it slept", async () => {
  const { rerender } = await suspendWithUnsavedWords(11_000, 0);
  // Its last words, just before it fell asleep: that timer is a different one.
  rerender({ content: "old and more words, the last" });
  await advance(1000);
  vi.setSystemTime(Date.now() + 120_000);
  await advance(10_000);
  expect(save).toHaveBeenCalledTimes(1);
});

// A browser runs the timers of a tab in the background once a minute.
it("saves in the background too, where every timer is late", async () => {
  const setTimer = globalThis.setTimeout;
  const late = (run: () => void, ms = 0) => setTimer(run, Math.ceil(ms / 60_000) * 60_000);
  vi.stubGlobal("setTimeout", late);
  try {
    const { rerender } = renderHook(
      ({ content }: { content: string }) => {
        const snapshot = useMemo(() => ({ content }), [content]);
        return useDraftAutosave({ draftId: "d1", enabled: true, snapshot });
      },
      { initialProps: { content: "old" } }
    );
    rerender({ content: "old and more" });
    for (let i = 0; i < 6; i++) {
      await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    }
    expect(save).toHaveBeenCalledTimes(1);
  } finally {
    vi.stubGlobal("setTimeout", setTimer);
    vi.unstubAllGlobals();
  }
});
