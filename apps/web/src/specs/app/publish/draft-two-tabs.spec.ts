import { act, renderHook } from "@testing-library/react";
import { useMemo } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ tab: "", save: vi.fn(), id: 0 }));
vi.mock("uuid", () => ({ v4: () => `tab-${++h.id}` }));
vi.mock("@/app/publish/_api", () => ({
  useSaveDraftApi: () => {
    const { tab } = h;
    return { mutateAsync: () => h.save(tab) };
  }
}));
vi.mock("@/core/hooks/use-active-username", () => ({ useActiveUsername: () => "alice" }));

const { useDraftAutosave } = await import("@/app/publish/_hooks/use-draft-autosave");

const advance = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += 500) {
    await act(async () => void (await vi.advanceTimersByTimeAsync(500)));
  }
};
type Post = { content: string; title?: string; settings?: object };
const openTab = (tab: string, text: string, name = "", stored?: object) =>
  renderHook(
    ({ content, title = "", settings }: Post) => {
      h.tab = tab;
      const snapshot = useMemo(() => ({ content, title, ...settings }), [content, title, settings]);
      const enabled = !!(content || title);
      return useDraftAutosave({ draftId: "d1", isLoaded: true, enabled, snapshot });
    },
    { initialProps: { content: text, title: name, settings: stored } as Post }
  );
const savedBy = () => h.save.mock.calls.map(([tab]) => tab);

beforeEach(() => {
  vi.useFakeTimers();
  h.save.mockReset();
  h.save.mockResolvedValue(undefined);
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

async function editInAnotherTabAndClose() {
  const first = openTab("first", "old");
  await advance(1000);
  const second = openTab("second", "old");
  await advance(4000);
  expect(second.result.current).toMatchObject({ isActiveTab: false, isOutdated: false });
  first.rerender({ content: "new" });
  await advance(80_000);
  expect(savedBy()).toContain("first");
  h.save.mockClear();
  first.unmount();
  await advance(20_000);
  return second;
}

it("a tab with an older text does not save it over what another tab wrote", async () => {
  const second = await editInAnotherTabAndClose();
  expect(second.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });

  // Not on the first keystroke either.
  second.rerender({ content: "old!" });
  await advance(80_000);
  expect(savedBy()).toEqual([]);
  await expect(second.result.current.flush()).rejects.toThrow();
});

it("also when that tab closed before it heard that its text was stored", async () => {
  const first = openTab("first", "old");
  await advance(1000);
  const second = openTab("second", "old");
  await advance(1000);
  h.save.mockReturnValue(new Promise(() => {}));
  first.rerender({ content: "new" });
  await advance(12_000);
  expect(savedBy()).toEqual(["first"]);
  first.unmount();
  await advance(20_000);
  expect(second.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });
});

it("also when this tab loaded the old text while the new one was on its way", async () => {
  const first = openTab("first", "old");
  await advance(1000);
  let answer = () => {};
  h.save.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
  first.rerender({ content: "new" });
  await advance(12_000);
  const second = openTab("second", "old");
  await advance(1000);
  answer();
  await advance(1000);
  first.unmount();
  await advance(20_000);
  expect(second.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });
});

it("also when that tab closed before the answer", async () => {
  const first = openTab("first", "old");
  await advance(1000);
  h.save.mockReturnValue(new Promise(() => {}));
  first.rerender({ content: "new" });
  await advance(12_000);
  const second = openTab("second", "old");
  await advance(1000);
  first.unmount();
  await advance(20_000);
  expect(second.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });
});

it("an old save without an answer does not matter", async () => {
  const first = openTab("first", "old");
  h.save.mockReturnValue(new Promise(() => {}));
  first.rerender({ content: "new" });
  await advance(12_000);
  first.unmount();
  await advance(80_000);
  const second = openTab("second", "changed on the phone");
  await advance(4000);
  expect(second.result.current).toMatchObject({ isActiveTab: true, isOutdated: false });
});

it("a save that waited is recorded with the text it sends", async () => {
  const first = openTab("first", "old");
  await advance(1000);
  let answer = () => {};
  h.save.mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
  first.rerender({ content: "new" });
  await advance(12_000);
  const waiting = first.result.current.flush();
  first.rerender({ content: "newer" });
  const second = openTab("second", "new");
  await advance(1000);
  answer();
  await act(async () => void (await waiting));
  expect(savedBy()).toEqual(["first", "first"]);
  first.unmount();
  await advance(20_000);
  expect(second.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });
});

it.each([
  ["beneficiaries", { beneficiaries: [{ account: "bob", weight: 1000 }] }, true],
  ["the reward", { reward: "sp" }, true],
  ["a poll", { poll: { title: "Tea?" } }, true],
  ["a share the page adds itself", { beneficiaries: [{ account: "ecency", weight: 100 }] }, false],
  [
    "the community's share",
    { tags: ["hive-1"], beneficiaries: [{ account: "hive-1", weight: 100 }] },
    false
  ]
])("tells a draft with %s from one without", async (_, settings, isOther) => {
  const stored = { tags: (settings as { tags?: string[] }).tags };
  const first = openTab("first", "text", "", stored);
  await advance(1000);
  const second = openTab("second", "text", "", stored);
  await advance(1000);
  window.dispatchEvent(new Event("keydown"));
  first.rerender({ content: "text", settings });
  await act(async () => void (await first.result.current.flush()));
  first.unmount();
  await advance(20_000);
  expect(second.result.current.isOutdated).toBe(isOther);
});

it("until its author keeps that text", async () => {
  const second = await editInAnotherTabAndClose();
  act(() => second.result.current.keepThisVersion());
  expect(second.result.current).toMatchObject({ isActiveTab: true, isOutdated: false });
  await advance(12_000);
  expect(savedBy()).toEqual(["second"]);
});

it("also when this tab had saved that same text before", async () => {
  const first = openTab("first", "old");
  first.rerender({ content: "mine" });
  await advance(12_000);
  expect(savedBy()).toEqual(["first"]);
  const theirs = { id: "s", tabId: "other", at: Date.now(), text: "9:9" };
  localStorage.setItem("ecency_draft-tab-saves", JSON.stringify({ d1: theirs }));
  await advance(4000);
  expect(first.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });
  act(() => first.result.current.keepThisVersion());
  await advance(80_000);
  expect(savedBy()).toEqual(["first", "first"]);
});

it("a tab that only looked at the draft does not make the other one older", async () => {
  const first = openTab("first", "old");
  await advance(1000);
  // Hidden before its new words were saved.
  first.rerender({ content: "old and new words" });
  localStorage.setItem(
    "draft-tab-lock:d1",
    JSON.stringify({ tabId: `tab-${h.id + 1}`, lastHeartbeat: Date.now() })
  );
  const second = openTab("second", "old");
  await advance(1000);
  await act(async () => void (await second.result.current.flush()));
  expect(savedBy()).toEqual(["second"]);
  second.unmount();
  await advance(80_000);
  expect(first.result.current).toMatchObject({ isActiveTab: true, isOutdated: false });
  expect(savedBy()).toEqual(["second", "first"]);
});

it("a clock that was set back does not matter", async () => {
  vi.setSystemTime(Date.now() + 86_400_000);
  const first = openTab("first", "old");
  first.rerender({ content: "new" });
  await advance(12_000);
  expect(savedBy()).toEqual(["first"]);
  first.unmount();
  vi.setSystemTime(Date.now() - 86_400_000);
  const second = openTab("second", "newer");
  await advance(4000);
  expect(second.result.current).toMatchObject({ isActiveTab: true, isOutdated: false });
});

it("a lock left by a crashed tab ends as well when the clock was set back", async () => {
  const lock = { tabId: "crashed", lastHeartbeat: Date.now() + 3_600_000 };
  localStorage.setItem("draft-tab-lock:d1", JSON.stringify(lock));
  const { result } = openTab("first", "new");
  await advance(4000);
  expect(result.current.isActiveTab).toBe(true);
});

it("a draft that is only opened is not saved, a pasted text in an empty one is", async () => {
  const first = openTab("first", "as it is stored");
  await advance(80_000);
  first.unmount();
  expect(savedBy()).toEqual([]);
  const second = openTab("second", "");
  await advance(4000);
  second.rerender({ content: "all of it at once" });
  await advance(12_000);
  expect(savedBy()).toEqual(["second"]);
});

it("blanks at the ends, which a draft does not keep, are no other text", async () => {
  const first = openTab("first", "body", "My title");
  await advance(1000);
  const second = openTab("second", "body", "My title");
  window.dispatchEvent(new Event("keydown"));
  first.rerender({ content: "body", title: "My title " });
  await advance(12_000);
  expect(savedBy()).toEqual(["first"]);
  first.unmount();
  await advance(20_000);
  expect(second.result.current).toMatchObject({ isActiveTab: true, isOutdated: false });
});

it("a tab opened after the last save goes on by itself", async () => {
  const first = openTab("first", "old");
  first.rerender({ content: "new" });
  await advance(12_000);
  expect(savedBy()).toEqual(["first"]);
  const second = openTab("second", "new");
  await advance(4000);
  first.unmount();
  await advance(4000);
  expect(second.result.current).toMatchObject({ isActiveTab: true, isOutdated: false });
});

it("so does a tab that was reloaded, whose lock is still there", async () => {
  const first = openTab("first", "old");
  first.rerender({ content: "new" });
  await advance(12_000);
  const lock = localStorage.getItem("draft-tab-lock:d1")!;
  expect(lock).toContain("tab-");
  first.unmount();
  localStorage.setItem("draft-tab-lock:d1", lock);
  const reloaded = openTab("first", "new");
  await advance(15_000);
  expect(reloaded.result.current).toMatchObject({ isActiveTab: true, isOutdated: false });
});
