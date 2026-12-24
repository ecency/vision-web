import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ save: vi.fn(async () => undefined), state: {} as object, id: 0 }));
vi.mock("uuid", () => ({ v4: () => `tab-${++h.id}` }));
vi.mock("@/app/publish/_api", () => ({ useSaveDraftApi: () => ({ mutateAsync: h.save }) }));
vi.mock("@/app/publish/_hooks/use-publish-state", () => ({ usePublishState: () => h.state }));
vi.mock("@/core/hooks/use-active-username", () => ({ useActiveUsername: () => "alice" }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));

const { useAutoSavePublishDraft } = await import("@/app/publish/_hooks/use-auto-save-draft");

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

const { usePublishAutosave } = await import("@/app/publish/_hooks/use-publish-autosave");

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => void vi.useRealTimers());

it("a draft is not saved because the posts it links to have arrived", async () => {
  h.state = { title: "My title", content: "a link", postLinks: [], thumbnails: [] };
  const { rerender } = renderHook(() => useAutoSavePublishDraft("edit", "d1"));
  await advance(1000);
  window.dispatchEvent(new Event("pointerdown"));
  h.state = { ...h.state, postLinks: [{ author: "bob", permlink: "a-post" }] };
  rerender();
  await advance(20_000);
  expect(h.save).not.toHaveBeenCalled();

  h.state = { ...h.state, content: "a link and more" };
  rerender();
  await advance(12_000);
  expect(h.save).toHaveBeenCalledTimes(1);
});

it.each([
  ["picked by its author makes another tab the older one", "b.png", true],
  ["filled in by the page does not", "a.png", false]
])("a picture %s", async (_, selectedThumbnail, isOther) => {
  const stored = {
    title: "T",
    content: "a b",
    selectedThumbnail: "",
    thumbnails: ["a.png", "b.png"]
  };
  const states = { first: stored, second: stored };
  const open = (tab: "first" | "second") =>
    renderHook(() => {
      h.state = states[tab];
      return useAutoSavePublishDraft("edit", "d2");
    });
  const first = open("first");
  await advance(1000);
  const second = open("second");
  await advance(1000);
  states.first = { ...stored, selectedThumbnail };
  first.rerender();
  await act(async () => void (await first.result.current.flush()));
  first.unmount();
  for (let i = 0; i < 40; i++) await advance(500);
  expect(second.result.current.isOutdated).toBe(isOther);
});

it("a new post's draft counts the picture as well", async () => {
  h.state = { title: "T", content: "a b", selectedThumbnail: "", thumbnails: ["a.png"] };
  const { result, rerender } = renderHook(() => usePublishAutosave());
  h.save.mockResolvedValue("d3" as never);
  await act(async () => void (await result.current.flush()));
  const saved = () => JSON.parse(localStorage.getItem("ecency_draft-tab-saves") ?? "{}").d3?.text;
  const before = saved();
  h.state = { ...h.state, selectedThumbnail: "b.png" };
  rerender();
  await act(async () => void (await result.current.flush()));
  expect(before).toBeTruthy();
  expect(saved()).not.toBe(before);
});
