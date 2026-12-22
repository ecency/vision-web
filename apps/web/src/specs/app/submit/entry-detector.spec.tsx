import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ getPost: vi.fn(), normalize: vi.fn(), error: vi.fn() }));

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return {
    ...actual,
    getPostQueryOptions: (author: string, permlink: string) => ({
      queryKey: actual.QueryKeys.posts.entry(`/@${author}/${permlink}`),
      queryFn: () => h.getPost(author, permlink)
    }),
    getNormalizePostQueryOptions: (post: { author: string; permlink: string }) => ({
      queryKey: actual.QueryKeys.posts.normalize(post?.author ?? "", post?.permlink ?? ""),
      queryFn: () => h.normalize(post)
    })
  };
});
vi.mock("@/features/shared", () => ({ error: h.error }));

import { useEntryDetector } from "@/app/submit/_hooks/entry-detector";

const post = (body: string) => ({ author: "alice", permlink: "p", title: "t", body });

describe("useEntryDetector", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    h.getPost.mockReset();
    h.normalize.mockReset().mockImplementation(async (entry) => ({ ...entry }));
    h.error.mockReset();
    // The app's own defaults, which keep an answer around between two edits.
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: 60_000, refetchOnMount: false }
      }
    });
  });

  function open(permlink = "p") {
    const onDetected = vi.fn();
    const view = renderHook(() => useEntryDetector("@alice", permlink, onDetected), {
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      )
    });
    return { ...view, onDetected };
  }

  it("loads the same post again within minutes, with its current text", async () => {
    h.getPost.mockResolvedValue(post("first"));
    const first = open();
    await waitFor(() => expect(first.onDetected).toHaveBeenCalledWith(post("first")));
    first.unmount();

    h.getPost.mockResolvedValue(post("edited"));
    const second = open();

    await waitFor(() => expect(second.onDetected).toHaveBeenCalled());
    expect(second.onDetected.mock.calls).toEqual([[post("edited")]]);
  });

  it.each([
    ["answers with nothing", async () => null],
    [
      "says it does not exist",
      async () => {
        throw new Error("Assert Exception:Post alice/gone does not exist");
      }
    ]
  ])("reports a missing post when the node %s", async (_case, answer) => {
    h.getPost.mockImplementation(answer);

    const { onDetected } = open("gone");

    await waitFor(() => expect(onDetected).toHaveBeenCalled());
    expect(onDetected.mock.calls).toEqual([[undefined]]);
    expect(h.error).not.toHaveBeenCalled();
  });

  it("does not call a failed request a missing post", async () => {
    h.getPost.mockRejectedValue(new Error("Request timed out"));

    const { onDetected } = open();

    await waitFor(() => expect(h.error).toHaveBeenCalled(), { timeout: 4000 });
    expect(onDetected).not.toHaveBeenCalled();
  });

  it("asks again after a request that failed", async () => {
    h.getPost.mockRejectedValueOnce(new Error("Request timed out")).mockResolvedValue(post("first"));

    const { onDetected } = open();

    await waitFor(() => expect(onDetected).toHaveBeenCalledWith(post("first")), { timeout: 4000 });
    expect(h.error).not.toHaveBeenCalled();
  });

  it("does not load again over the author's edits", async () => {
    h.getPost.mockResolvedValue(post("first"));
    const { onDetected, rerender } = open();
    await waitFor(() => expect(onDetected).toHaveBeenCalledTimes(1));

    h.getPost.mockResolvedValue(post("changed elsewhere"));
    await act(async () => {
      await queryClient.refetchQueries();
    });
    rerender();

    expect(onDetected).toHaveBeenCalledTimes(1);
  });
});
