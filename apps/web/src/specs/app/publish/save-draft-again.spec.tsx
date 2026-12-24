import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  addDraft: vi.fn(),
  updateDraft: vi.fn(),
  stored: [] as object[],
  read: vi.fn(),
  post: {} as Record<string, unknown>,
  rerender: () => {}
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token"),
  ensureValidToken: vi.fn(async () => "mock-token")
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk")),
  EcencyAnalytics: { useRecordActivity: () => ({ mutateAsync: vi.fn() }) },
  addDraft: h.addDraft,
  updateDraft: h.updateDraft,
  getDraftsQueryOptions: (username: string) => ({
    queryKey: ["posts", "drafts", username],
    queryFn: h.read
  })
}));
vi.mock("@/features/shared", () => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ username: "alice", activeUser: { username: "alice" } })
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/publish/_hooks", () => ({
  usePublishState: () => h.post
}));
vi.mock("@/features/entry-management/entry-metadata-manager/get-dimensions-from-data-url", () => ({
  getDimensionsFromDataUrl: async () => [0, 0]
}));

const { useSaveDraftApi } = await import("@/app/publish/_api/use-save-draft");

const draft = (_id: string, title: string, body: string, age = 0) => ({
  _id,
  title,
  body,
  timestamp: Date.now() - age
});
const openComposer = (known?: object[]) => {
  const client = new QueryClient();
  client.setQueryData(["posts", "drafts", "alice"], known);
  const { result, rerender } = renderHook(() => useSaveDraftApi(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  });
  h.rerender = rerender;
  return (isRetry: boolean) =>
    act(() => result.current.mutateAsync({ showToast: false, redirect: false, isRetry }));
};
/** The first save fails, then the composer tries again. */
const saveAgain = async (known?: object[]) => {
  const save = openComposer(known);
  h.addDraft.mockRejectedValueOnce(new Error("network"));
  await expect(save(false)).rejects.toThrow();
  return save(true);
};

beforeEach(() => {
  h.post = { title: "A walk ", content: "By the river\n", tags: ["walk"] };
  h.addDraft.mockReset().mockResolvedValue({ drafts: [draft("new", "A walk", "By the river")] });
  h.updateDraft.mockReset().mockResolvedValue({ drafts: [] });
  h.read.mockReset().mockImplementation(async () => h.stored);
});

it("a draft that was stored without an answer is not made twice but written again", async () => {
  h.stored = [draft("other", "A walk", "By the sea"), draft("kept", "A walk", "By the river")];
  expect(await saveAgain()).toBe("kept");
  expect(h.addDraft).toHaveBeenCalledTimes(1);
  expect(h.updateDraft.mock.calls[0].slice(1, 3)).toEqual(["kept", "A walk "]);
});

it("also when its author wrote on meanwhile", async () => {
  h.stored = [draft("kept", "A walk", "By the river")];
  h.addDraft.mockImplementationOnce(async () => {
    h.post = { ...h.post, content: "By the river and back" };
    throw new Error("network");
  });
  const save = openComposer();
  await expect(save(false)).rejects.toThrow();
  h.rerender();
  expect(await save(true)).toBe("kept");
  expect(h.updateDraft.mock.calls[0][3]).toBe("By the river and back");
});

it.each([
  ["it was not stored", async () => [draft("other", "A walk", "By the sea")]],
  ["only an older one is the same", async () => [draft("old", "A walk", "By the river", 6e6)]],
  ["the list cannot be read", () => Promise.reject(new Error("offline"))]
])("a draft is made when %s", async (_, read) => {
  h.read.mockImplementation(read);
  expect(await saveAgain()).toBe("new");
  expect(h.updateDraft).not.toHaveBeenCalled();
});

it("it is still found after the tries in between failed", async () => {
  const save = openComposer();
  const failed = new Error("network");
  h.addDraft.mockRejectedValueOnce(failed);
  await expect(save(false)).rejects.toThrow();
  h.stored = [draft("kept", "A walk", "By the river")];
  h.updateDraft.mockRejectedValueOnce(failed);
  await expect(save(true)).rejects.toThrow();
  h.read.mockRejectedValueOnce(failed);
  h.addDraft.mockRejectedValueOnce(failed);
  await expect(save(true)).rejects.toThrow();
  expect(await save(true)).toBe("kept");
});

it("a template of the same post is not written over", async () => {
  h.stored = [{ ...draft("template", "A walk", "By the river"), meta: { postTemplate: true } }];
  expect(await saveAgain()).toBe("new");
  expect(h.updateDraft).not.toHaveBeenCalled();
});

it("nor is a draft with the same text that was there before", async () => {
  h.stored = [draft("before", "A walk", "By the river")];
  expect(await saveAgain(h.stored)).toBe("new");
  expect(h.updateDraft).not.toHaveBeenCalled();
});

it("the next post is not written over the last one after a try that sent nothing", async () => {
  const save = openComposer();
  expect(await save(false)).toBe("new");
  h.stored = [draft("new", "A walk", "By the river")];
  h.post = { title: "Recipe", content: "![](blob:https://ecency.com/1b2c) A cake", tags: [] };
  h.rerender();
  await expect(save(false)).rejects.toThrow();
  h.post = { title: "Recipe", content: "A cake", tags: [] };
  h.rerender();
  h.addDraft.mockResolvedValue({ drafts: [draft("second", "Recipe", "A cake"), ...h.stored] });
  expect(await save(true)).toBe("second");
  expect(h.updateDraft).not.toHaveBeenCalled();
});

it("a first save does not look for one", async () => {
  h.stored = [draft("kept", "A walk", "By the river")];
  expect(await openComposer()(false)).toBe("new");
  expect(h.read).not.toHaveBeenCalled();
});
