import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ addDraft: vi.fn(), updateDraft: vi.fn(), stored: [] as object[], read: vi.fn() }));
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
  usePublishState: () => ({ title: "A walk ", content: "By the river\n", tags: ["walk"] })
}));
vi.mock("@/features/entry-management/entry-metadata-manager/get-dimensions-from-data-url", () => ({
  getDimensionsFromDataUrl: async () => [0, 0]
}));

const { useSaveDraftApi } = await import("@/app/publish/_api/use-save-draft");

const draft = (_id: string, title: string, body: string) => ({ _id, title, body, timestamp: 1 });
const save = async (isRetry: boolean) => {
  const { result } = renderHook(() => useSaveDraftApi(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    )
  });
  let id: string | undefined;
  await act(async () => {
    id = await result.current.mutateAsync({ showToast: false, redirect: false, isRetry });
  });
  return id;
};

beforeEach(() => {
  h.addDraft.mockReset().mockResolvedValue({ drafts: [draft("new", "A walk", "By the river")] });
  h.updateDraft.mockReset().mockResolvedValue({ drafts: [] });
  h.read.mockReset().mockImplementation(async () => h.stored);
});

it("a draft that was stored without an answer is not made twice but written again", async () => {
  h.stored = [draft("other", "A walk", "By the sea"), draft("kept", "A walk", "By the river")];
  expect(await save(true)).toBe("kept");
  expect(h.addDraft).not.toHaveBeenCalled();
  expect(h.updateDraft.mock.calls[0].slice(1, 3)).toEqual(["kept", "A walk "]);
});

it("one that was not stored is made", async () => {
  h.stored = [draft("other", "A walk", "By the sea")];
  expect(await save(true)).toBe("new");
});

it("a first save does not look for one", async () => {
  h.stored = [draft("kept", "A walk", "By the river")];
  expect(await save(false)).toBe("new");
  expect(h.read).not.toHaveBeenCalled();
});
