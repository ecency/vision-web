import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ save: vi.fn(async () => undefined), state: {} as object }));
vi.mock("@/app/publish/_api", () => ({ useSaveDraftApi: () => ({ mutateAsync: h.save }) }));
vi.mock("@/app/publish/_hooks/use-publish-state", () => ({ usePublishState: () => h.state }));
vi.mock("@/core/hooks/use-active-username", () => ({ useActiveUsername: () => "alice" }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));

const { useAutoSavePublishDraft } = await import("@/app/publish/_hooks/use-auto-save-draft");

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => void vi.useRealTimers());

it("a draft is not saved because the posts it links to have arrived", async () => {
  h.state = { title: "My title", content: "a link", postLinks: [] };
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
