import { act, renderHook } from "@testing-library/react";
import { useMemo } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
const { settleSave } = await import("@/app/publish/_hooks/use-draft-tab-coordinator");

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

it("a tab that slept while its save was on its way asks before it goes on over a newer text", async () => {
  const first = openTab("first", "old");
  await advance(1000);
  let answer = () => {};
  h.save.mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
  first.rerender({ content: "new" });
  await advance(12_000);
  // Its lock got old, and the next tab took it.
  const tabId = `tab-${h.id + 1}`;
  const second = openTab("second", "new");
  localStorage.setItem("draft-tab-lock:d1", JSON.stringify({ tabId, lastHeartbeat: Date.now() }));
  await advance(1000);
  second.rerender({ content: "new, and much more" });
  await advance(12_000);
  expect(savedBy()).toEqual(["first", "second"]);
  second.unmount();

  answer();
  await advance(5000);
  first.rerender({ content: "new, and a word" });
  await advance(80_000);
  expect(savedBy()).toEqual(["first", "second"]);
  expect(first.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });
});

describe("the last save of a page that was left while another one was on its way", () => {
  async function leaveWhileSaving() {
    const first = openTab("first", "old");
    await advance(1000);
    let answer = () => {};
    h.save.mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
    first.rerender({ content: "new" });
    await advance(12_000);
    expect(savedBy()).toEqual(["first"]);
    first.rerender({ content: "new, and a word" });
    first.unmount();
    const second = openTab("second", "new");
    await advance(1000);
    return { second, answer };
  }

  it("does not replace what another tab saved since, and that tab asks", async () => {
    const { second, answer } = await leaveWhileSaving();
    second.rerender({ content: "new, and much more" });
    await advance(12_000);
    expect(savedBy()).toEqual(["first", "second"]);

    // The server may have stored the two the other way round, or have a text from elsewhere by now.
    answer();
    await advance(80_000);
    expect(savedBy()).toEqual(["first", "second"]);
    expect(second.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });

    act(() => second.result.current.keepThisVersion());
    await advance(300_000);
    expect(savedBy()).toEqual(["first", "second", "second"]);
    expect(second.result.current).toMatchObject({ isActiveTab: true, isOutdated: false });
  });

  it("that tab asks also when its own save was still on its way", async () => {
    const { second, answer } = await leaveWhileSaving();
    let answerSecond = () => {};
    h.save.mockReturnValueOnce(new Promise<void>((resolve) => (answerSecond = resolve)));
    second.rerender({ content: "new, and much more" });
    await advance(12_000);
    answer();
    await advance(1000);
    answerSecond();
    await advance(4000);
    expect(second.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });
  });

  it.each([
    ["that save", 12_000],
    ["one with the button", 0]
  ])("the text its author keeps is sent also when %s was still on its way", async (_, wait) => {
    const { second, answer } = await leaveWhileSaving();
    let answerSecond = () => {};
    h.save.mockReturnValueOnce(new Promise<void>((resolve) => (answerSecond = resolve)));
    second.rerender({ content: "new, and much more" });
    // The page is left as soon as the button is done, and shows what the server has then.
    let savedWhenDone: string[] | undefined;
    if (wait) await advance(wait);
    else void second.result.current.flush().then(() => (savedWhenDone = savedBy()));
    await advance(1000);
    expect(savedBy()).toEqual(["first", "second"]);
    answer();
    await advance(4000);
    expect(second.result.current.isOutdated).toBe(true);
    act(() => second.result.current.keepThisVersion());
    await advance(1000);
    answerSecond();
    await advance(300_000);
    expect(savedBy()).toEqual(["first", "second", "second"]);
    expect(savedWhenDone).toEqual(wait ? undefined : ["first", "second", "second"]);
  });

  it("so does the next tab with that text, before it goes on", async () => {
    const { second, answer } = await leaveWhileSaving();
    second.rerender({ content: "new, and much more" });
    await advance(12_000);
    const third = openTab("third", "new, and much more");
    await advance(1000);
    answer();
    await advance(1000);
    second.unmount();
    await advance(80_000);
    expect(savedBy()).toEqual(["first", "second"]);
    expect(third.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });

    // Whoever loads the draft has what the server has.
    third.unmount();
    const loaded = openTab("fourth", "new");
    await advance(2000);
    expect(loaded.result.current).toMatchObject({ isActiveTab: true, isOutdated: false });
  });

  it("goes out as long as no other tab saved, and that tab is told", async () => {
    const { second, answer } = await leaveWhileSaving();
    answer();
    await advance(4000);
    expect(savedBy()).toEqual(["first", "first"]);
    expect(second.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });
  });
});

describe("a page that was reloaded with the old text", () => {
  const LOCK = "draft-tab-lock:d1";
  async function saveAndReload(answer: () => Promise<void>) {
    const first = openTab("first", "old");
    await advance(1000);
    h.save.mockImplementation(answer);
    first.rerender({ content: "new" });
    await advance(12_000);
    expect(savedBy()).toEqual(["first"]);
    // Nothing cleans up after a page that is reloaded.
    const lock = localStorage.getItem(LOCK)!;
    first.unmount();
    localStorage.setItem(LOCK, lock);
    await advance(500);
    h.save.mockResolvedValue(undefined);
    const reloaded = openTab("first", "old");
    await advance(14_000);
    return reloaded;
  }

  it("goes on when the server had refused its save", async () => {
    const refused = Object.assign(new Error("Not acceptable"), { status: 406 });
    const page = await saveAndReload(() => Promise.reject(refused));
    expect(page.result.current).toMatchObject({ isActiveTab: true, isOutdated: false });
  });

  it("asks when nobody knows whether its save was stored, and once only", async () => {
    const page = await saveAndReload(() => new Promise(() => {}));
    expect(page.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });
    settleSave("d1");
    page.unmount();
    const loaded = openTab("first", "old");
    await advance(2000);
    expect(loaded.result.current).toMatchObject({ isActiveTab: true, isOutdated: false });
  });
});

it("a tab that was opened more than a minute after a save went out hears of its answer", async () => {
  const first = openTab("first", "old");
  await advance(1000);
  let answer = () => {};
  h.save.mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
  first.rerender({ content: "new" });
  await advance(80_000);
  expect(savedBy()).toEqual(["first"]);
  const second = openTab("second", "old");
  await advance(1000);
  answer();
  await advance(1000);
  first.unmount();
  await advance(20_000);
  expect(second.result.current).toMatchObject({ isActiveTab: false, isOutdated: true });
});

it("a refused save leaves another tab's save as it was", async () => {
  const first = openTab("first", "old");
  await advance(1000);
  let refuse = (_: Error) => {};
  h.save.mockReturnValueOnce(new Promise<void>((_, reject) => (refuse = reject)));
  first.rerender({ content: "new" });
  await advance(12_000);
  const theirs = { id: "s", tabId: "other", at: Date.now(), text: "9:9" };
  localStorage.setItem("ecency_draft-tab-saves", JSON.stringify({ d1: theirs }));
  refuse(Object.assign(new Error("Not acceptable"), { status: 406 }));
  await advance(4000);
  expect(JSON.parse(localStorage.getItem("ecency_draft-tab-saves")!).d1).toEqual(theirs);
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
  [
    "a beneficiary that is a tag as well",
    { tags: ["hive-125125", "bob"], beneficiaries: [{ account: "bob", weight: 1000 }] },
    true
  ],
  [
    "a beneficiary that is the first tag, but no community",
    { tags: ["bob"], beneficiaries: [{ account: "bob", weight: 1000 }] },
    true
  ],
  ["the reward", { reward: "sp" }, true],
  ["a description of its author", { authorDescription: "What it is about" }, true],
  ["a poll", { poll: { title: "Tea?" } }, true],
  ["another picture on top", { shownThumbnail: "https://images.ecency.com/b.png" }, true],
  ["a description made from the text", { metaDescription: "text" }, false],
  ["a share the page adds itself", { beneficiaries: [{ account: "ecency", weight: 100 }] }, false],
  [
    "the community's share",
    { tags: ["hive-125125"], beneficiaries: [{ account: "hive-125125", weight: 100 }] },
    false
  ],
  [
    "the community's share for an account its owner named",
    {
      tags: ["hive-125125"],
      beneficiaries: [{ account: "carol", weight: 100, src: "COMMUNITY/hive-125125" }]
    },
    false
  ],
  [
    "what the author gave that account before",
    {
      tags: ["hive-125125"],
      beneficiaries: [{ account: "carol", weight: 500, src: "COMMUNITY/hive-125125/300" }]
    },
    true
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
