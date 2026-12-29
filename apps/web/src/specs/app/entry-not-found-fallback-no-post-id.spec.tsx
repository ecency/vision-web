import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { getPostQueryOptions } from "@ecency/sdk";
import { renderWithQueryClient } from "@/specs/test-utils";
import { EntryNotFoundFallback } from "@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-not-found-fallback";

// A post the server render missed is polled from the chain and, once found,
// the page refreshes into it. "Found" was `post_id > 1`, and Hive API nodes no
// longer return post_id, so a live post was never picked up and the page fell
// through to the deleted-post screen.

const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() })
}));

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@/utils/make-path")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));

vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: { updateEntryQueryData: vi.fn() }
}));

vi.mock(
  "@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/deleted-post-screen",
  () => ({ DeletedPostScreen: () => <div>deleted-post-screen</div> })
);
vi.mock(
  "@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-pending-index-view",
  () => ({ EntryPendingIndexView: () => <div>pending</div> })
);

describe("EntryNotFoundFallback with a chain entry that has no post_id", () => {
  beforeEach(() => {
    refresh.mockClear();
    vi.mocked(getPostQueryOptions).mockImplementation(
      (author: string, permlink?: string) =>
        ({
          queryKey: ["posts", "content", author, permlink],
          // What bridge.get_post returns now: the post, without post_id.
          queryFn: async () => ({ author, permlink, body: "live", created: "2026-11-14T06:40:00" })
        }) as unknown as ReturnType<typeof getPostQueryOptions>
    );
  });

  it("switches to the live post instead of verifying it as deleted", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderWithQueryClient(<EntryNotFoundFallback username="alice" permlink="live-post" />, {
      queryClient
    });

    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("never calls a post deleted that it found, also when the new page does not come", async () => {
    vi.useFakeTimers();
    try {
      renderWithQueryClient(<EntryNotFoundFallback username="alice" permlink="live-post" />);
      await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(screen.getByText("g.loading")).toBeTruthy();
      expect(screen.queryByText("deleted-post-screen")).toBeNull();

      await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
      expect(screen.queryByText("deleted-post-screen")).toBeNull();
      expect(screen.getByText("entry.unable-to-load")).toBeTruthy();

      fireEvent.click(screen.getByText("g.retry"));
      await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
      expect(screen.getByText("g.loading")).toBeTruthy();
      expect(refresh.mock.calls.length).toBeGreaterThan(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("EntryNotFoundFallback when the chain has no such post", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** The post is looked up three times, 3 s apart, before anything is concluded. */
  async function lookUp(error: { message: string; data?: unknown }) {
    vi.mocked(getPostQueryOptions).mockImplementation(
      (author: string, permlink?: string) =>
        ({
          queryKey: ["posts", "content", author, permlink],
          queryFn: async () => {
            throw Object.assign(new Error(error.message), error);
          }
        }) as unknown as ReturnType<typeof getPostQueryOptions>
    );
    renderWithQueryClient(<EntryNotFoundFallback username="alice" permlink="gone" />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
  }

  // The nodes' answers, word for word.
  it.each([
    ["was deleted", { message: "Invalid parameters", data: "Post alice/gone was deleted 1 time(s)" }],
    ["was never there", { message: "Assert Exception:Post alice/gone does not exist" }]
  ])("shows the deleted-post screen when it %s", async (_case, answer) => {
    await lookUp(answer);
    expect(screen.getByText("deleted-post-screen")).toBeTruthy();
    expect(screen.queryByText("entry.unable-to-load")).toBeNull();
  });

  it("offers a retry when the node could not be asked", async () => {
    await lookUp({ message: "Failed to fetch" });
    expect(screen.getByText("entry.unable-to-load")).toBeTruthy();
    expect(screen.queryByText("deleted-post-screen")).toBeNull();
  });
});
