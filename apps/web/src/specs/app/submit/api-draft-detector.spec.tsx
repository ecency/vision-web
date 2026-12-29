import React, { PropsWithChildren } from "react";
import {
  infiniteQueryOptions,
  QueryClient,
  QueryClientProvider,
  queryOptions
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The hook only touches these two SDK exports, so the module is re-mocked here
// (the global @ecency/sdk mock has no drafts query factory) with a queryFn the
// test controls.
const draftsQueryFn = vi.fn();
// All drafts, page by page. The plain list holds only those changed last.
const pageQueryFn = vi.fn();
// The real factory disables the query without a username and an access token; flip this
// to reproduce a signed-out / token-less editor.
const draftsQueryState = { enabled: true };

vi.mock("@ecency/sdk", async () => {
  const { QueryKeys } = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return {
    QueryKeys,
    getDraftsQueryOptions: (username?: string) =>
      queryOptions({
        queryKey: QueryKeys.posts.drafts(username),
        queryFn: () => draftsQueryFn(),
        enabled: draftsQueryState.enabled
      }),
    getDraftsInfiniteQueryOptions: (username?: string, _code?: string, limit?: number) =>
      infiniteQueryOptions({
        queryKey: QueryKeys.posts.draftsInfinite(username, limit),
        queryFn: ({ pageParam }) => pageQueryFn(pageParam),
        initialPageParam: 0,
        getNextPageParam: (last: { next?: number }) => last.next,
        enabled: draftsQueryState.enabled
      })
  };
});

import { QueryKeys } from "@ecency/sdk";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useApiDraftDetector } from "@/app/submit/_hooks/api-draft-detector";

const DRAFT = { _id: "draft-1", title: "t", body: "b", tags: "", meta: {} };

// renderHook swallows a render-time throw (result.current just stays undefined), so
// the hook renders under a boundary that records what it caught.
class ErrorBoundary extends React.Component<
  PropsWithChildren<{ onError: (e: Error) => void }>,
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    this.props.onError(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function setup(draftId: string | undefined) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });
  const onDraftLoaded = vi.fn();
  const onInvalidDraft = vi.fn();
  const renderErrors: Error[] = [];
  const rendered = renderHook(() => useApiDraftDetector(draftId, onDraftLoaded, onInvalidDraft), {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={queryClient}>
        <ErrorBoundary onError={(e) => renderErrors.push(e)}>{children}</ErrorBoundary>
      </QueryClientProvider>
    )
  });
  return { ...rendered, onDraftLoaded, onInvalidDraft, queryClient, renderErrors };
}

describe("useApiDraftDetector", () => {
  beforeEach(() => {
    draftsQueryFn.mockReset();
    pageQueryFn.mockReset().mockResolvedValue({ data: [] });
    draftsQueryState.enabled = true;
  });

  // Regression (Sentry ECENCY-NEXT-1FPT): `placeholderData: []` is only applied
  // while a query is pending, so a failed drafts request left `data` undefined and
  // `data.find(...)` threw a TypeError that took the whole submit page down.
  it("does not throw when the drafts request fails", async () => {
    draftsQueryFn.mockRejectedValue(new Error("Failed to fetch drafts: 502"));

    const { onDraftLoaded, onInvalidDraft, queryClient, renderErrors } = setup("draft-1");

    await waitFor(() =>
      expect(queryClient.getQueryState(["posts", "drafts", undefined])?.status).toBe("error")
    );

    expect(renderErrors).toEqual([]);
    expect(onDraftLoaded).not.toHaveBeenCalled();
    // A failed list is not evidence that the draft is gone, so the editor is left alone.
    expect(onInvalidDraft).not.toHaveBeenCalled();
  });

  it("loads the draft when the list resolves with it", async () => {
    draftsQueryFn.mockResolvedValue([DRAFT]);

    const { onDraftLoaded, onInvalidDraft } = setup("draft-1");

    await waitFor(() => expect(onDraftLoaded).toHaveBeenCalledTimes(1));
    expect(onDraftLoaded).toHaveBeenCalledWith(expect.objectContaining({ _id: "draft-1" }));
    expect(onInvalidDraft).not.toHaveBeenCalled();
  });

  it("reports an invalid draft only once the list has loaded without it", async () => {
    draftsQueryFn.mockResolvedValue([{ ...DRAFT, _id: "other-draft" }]);

    const { onDraftLoaded, onInvalidDraft } = setup("draft-1");

    await waitFor(() => expect(onInvalidDraft).toHaveBeenCalledTimes(1));
    expect(onDraftLoaded).not.toHaveBeenCalled();
  });

  describe("a draft that is not among those changed last", () => {
    const others = [{ ...DRAFT, _id: "other-draft" }];

    beforeEach(() => draftsQueryFn.mockResolvedValue(others));

    it("is found on the later pages", async () => {
      pageQueryFn.mockImplementation(async (page: number) =>
        page === 2 ? { data: [DRAFT] } : { data: others, next: page + 1 }
      );

      const { onDraftLoaded, onInvalidDraft } = setup("draft-1");

      await waitFor(() => expect(onDraftLoaded).toHaveBeenCalledTimes(1));
      expect(onDraftLoaded).toHaveBeenCalledWith(expect.objectContaining({ _id: "draft-1" }));
      expect(onInvalidDraft).not.toHaveBeenCalled();
    });

    it("is gone only when the last page does not have it", async () => {
      let last: (page: unknown) => void = () => {};
      pageQueryFn.mockImplementation(async (page: number) =>
        page === 0 ? { data: others, next: 1 } : new Promise((resolve) => (last = resolve))
      );

      const { onInvalidDraft } = setup("draft-1");

      await waitFor(() => expect(pageQueryFn).toHaveBeenLastCalledWith(1));
      expect(onInvalidDraft).not.toHaveBeenCalled();
      await act(async () => last({ data: [] }));
      await waitFor(() => expect(onInvalidDraft).toHaveBeenCalledTimes(1));
    });

    it("is not taken for gone when a page can not be read", async () => {
      pageQueryFn.mockImplementation(async (page: number) => {
        // Not at once, or React would never see the page being fetched.
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (page > 0) throw new Error("Failed to fetch drafts: 502");
        return { data: others, next: 1 };
      });

      const { result, onDraftLoaded, onInvalidDraft } = setup("draft-1");

      await waitFor(() => expect(result.current?.isError).toBe(true));
      await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 60))));
      expect(onInvalidDraft).not.toHaveBeenCalled();
      expect(pageQueryFn).toHaveBeenCalledTimes(2);

      pageQueryFn.mockResolvedValue({ data: [DRAFT] });
      act(() => result.current.retry());
      await waitFor(() => expect(onDraftLoaded).toHaveBeenCalledTimes(1));
      expect(result.current.isError).toBe(false);
    });

    it("costs no further request when the plain list has the draft", async () => {
      draftsQueryFn.mockResolvedValue([DRAFT]);

      const { onDraftLoaded } = setup("draft-1");

      await waitFor(() => expect(onDraftLoaded).toHaveBeenCalledTimes(1));
      expect(pageQueryFn).not.toHaveBeenCalled();
    });
  });

  it("can be asked for again when the list can not be read", async () => {
    draftsQueryFn.mockRejectedValueOnce(new Error("Failed to fetch drafts: 502"));

    const { result, onDraftLoaded } = setup("draft-1");
    await waitFor(() => expect(result.current?.isError).toBe(true));

    draftsQueryFn.mockResolvedValue([DRAFT]);
    act(() => result.current.retry());
    await waitFor(() => expect(onDraftLoaded).toHaveBeenCalledTimes(1));
    expect(result.current.isError).toBe(false);
  });

  it("reports no error to somebody who writes a new post", async () => {
    draftsQueryFn.mockRejectedValue(new Error("Failed to fetch drafts: 502"));

    const { result, queryClient } = setup(undefined);

    await waitFor(() =>
      expect(queryClient.getQueryState(["posts", "drafts", undefined])?.status).toBe("error")
    );
    expect(result.current.isError).toBe(false);
  });

  // A user with no drafts opening a stale draft URL still has to reach the no-draft
  // state: a successful empty list proves the draft is absent just as a populated one does.
  it("reports an invalid draft when the list loads empty", async () => {
    draftsQueryFn.mockResolvedValue([]);

    const { onDraftLoaded, onInvalidDraft } = setup("draft-1");

    await waitFor(() => expect(onInvalidDraft).toHaveBeenCalledTimes(1));
    expect(onDraftLoaded).not.toHaveBeenCalled();
  });

  // A disabled query keeps `placeholderData: []` and query-core reports that placeholder
  // as status "success" with `isPlaceholderData: true`, so "success and idle" alone would
  // read a signed-out editor as a loaded, empty drafts list and throw the draft away.
  it("does not report an invalid draft while the query is disabled", async () => {
    draftsQueryState.enabled = false;

    const { onDraftLoaded, onInvalidDraft, queryClient } = setup("draft-1");

    await waitFor(() =>
      expect(queryClient.getQueryState(["posts", "drafts", undefined])?.fetchStatus).toBe("idle")
    );
    expect(draftsQueryFn).not.toHaveBeenCalled();
    expect(onInvalidDraft).not.toHaveBeenCalled();
    expect(onDraftLoaded).not.toHaveBeenCalled();
  });

  it("does not report an invalid draft when no draft is being edited", async () => {
    draftsQueryFn.mockResolvedValue([]);

    const { onInvalidDraft, queryClient } = setup(undefined);

    await waitFor(() =>
      expect(queryClient.getQueryState(["posts", "drafts", undefined])?.status).toBe("success")
    );
    expect(onInvalidDraft).not.toHaveBeenCalled();
  });

  const LIST = ["posts", "drafts", undefined];
  const pages = (limit: number) => QueryKeys.posts.draftsInfinite(undefined, limit);

  /** Opens the draft with an older copy of it cached, under the app's own query defaults. */
  function openCached(cache: "list" | "infinite" | "search") {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 60_000, refetchOnMount: false } }
    });
    if (cache === "list") queryClient.setQueryData(LIST, [DRAFT]);
    else {
      queryClient.setQueryData(pages(cache === "search" ? 100 : 10), {
        pages: [{ data: [DRAFT] }],
        pageParams: [0]
      });
    }
    const onDraftLoaded = vi.fn();
    const onInvalidDraft = vi.fn();
    const view = renderHook(() => useApiDraftDetector("draft-1", onDraftLoaded, onInvalidDraft), {
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      )
    });
    return { ...view, queryClient, onDraftLoaded, onInvalidDraft };
  }

  // The draft may have been edited on another device since. Loading the older copy would
  // autosave it over the newer one.
  it.each(["list", "infinite"] as const)(
    "loads the server's copy, not an older one cached in the %s",
    async (cache) => {
      draftsQueryFn.mockResolvedValue([{ ...DRAFT, body: "newer" }]);
      const { onDraftLoaded } = openCached(cache);
      await waitFor(() => expect(onDraftLoaded).toHaveBeenCalled());
      expect(onDraftLoaded.mock.calls.map(([draft]) => draft.body)).toEqual(["newer"]);
    }
  );

  // The list has only the drafts changed last. The pages may be cached, too.
  describe.each(["infinite", "search"] as const)(
    "an older copy cached in the pages (%s) of a draft that is not in the list",
    (cache) => {
      const later = () => new Promise((resolve) => setTimeout(resolve, 5));
      beforeEach(() => draftsQueryFn.mockResolvedValue([]));

      it("does not get ahead of the server's", async () => {
        pageQueryFn.mockImplementation(async (page: number) => {
          await later();
          return page === 0 ? { data: [], next: 1 } : { data: [{ ...DRAFT, body: "newer" }] };
        });
        const { onDraftLoaded } = openCached(cache);
        await waitFor(() => expect(onDraftLoaded).toHaveBeenCalled());
        expect(onDraftLoaded.mock.calls.map(([draft]) => draft.body)).toEqual(["newer"]);
      });

      // Deleting another draft cancels what is on its way.
      it("does not count as the answer of a request that was cancelled", async () => {
        pageQueryFn.mockReturnValueOnce(new Promise(() => {}));
        pageQueryFn.mockResolvedValue({ data: [{ ...DRAFT, body: "newer" }] });
        const { onDraftLoaded, queryClient, result } = openCached(cache);
        await waitFor(() => expect(pageQueryFn).toHaveBeenCalledTimes(1));
        expect(result.current.isLoading).toBe(true);
        await act(async () => void (await queryClient.cancelQueries({ queryKey: pages(100) })));

        await waitFor(() => expect(onDraftLoaded).toHaveBeenCalled());
        expect(onDraftLoaded.mock.calls.map(([draft]) => draft.body)).toEqual(["newer"]);
        await waitFor(() => expect(result.current.isLoading).toBe(false));
      });

      it("is loaded when the server's can not be read", async () => {
        pageQueryFn.mockImplementation(async () => {
          await later();
          throw new Error("502");
        });
        const { onDraftLoaded, onInvalidDraft } = openCached(cache);
        await waitFor(() => expect(onDraftLoaded).toHaveBeenCalledWith(DRAFT));
        expect(onInvalidDraft).not.toHaveBeenCalled();
      });
    }
  );

  // Without an access token nothing is asked, and the cached list says nothing about the server.
  it("does not take a draft for gone that a cached list lacks when nothing can be asked", async () => {
    draftsQueryState.enabled = false;
    const queryClient = new QueryClient();
    queryClient.setQueryData(LIST, [{ ...DRAFT, _id: "other-draft" }]);
    const onInvalidDraft = vi.fn();
    renderHook(() => useApiDraftDetector("draft-1", vi.fn(), onInvalidDraft), {
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      )
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
    await act(settle);
    // A change of the cached list is no answer either.
    act(() => void queryClient.setQueryData(LIST, [{ ...DRAFT, _id: "another-draft" }]));
    await act(settle);

    expect(pageQueryFn).not.toHaveBeenCalled();
    expect(onInvalidDraft).not.toHaveBeenCalled();
  });

  // A draft created seconds ago can be missing from a list a lagging server answers with.
  it("loads the cached copy when the server's list does not have the draft", async () => {
    draftsQueryFn.mockResolvedValue([]);
    const { onDraftLoaded, onInvalidDraft } = openCached("list");
    await waitFor(() => expect(onDraftLoaded).toHaveBeenCalledWith(DRAFT));
    expect(onInvalidDraft).not.toHaveBeenCalled();
  });

  it("does not load the draft of an account that was left", async () => {
    const as = (username: string) =>
      vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username } } as never);
    as("alice");
    draftsQueryFn.mockReturnValueOnce(new Promise(() => {})).mockResolvedValue([]);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(["posts", "drafts", "alice"], [DRAFT]);
    const onDraftLoaded = vi.fn();
    const onInvalidDraft = vi.fn();
    const { rerender } = renderHook(
      () => useApiDraftDetector("draft-1", onDraftLoaded, onInvalidDraft),
      {
        wrapper: ({ children }: PropsWithChildren) => (
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        )
      }
    );
    as("bob");
    rerender();
    await waitFor(() => expect(onInvalidDraft).toHaveBeenCalled());
    expect(onDraftLoaded).not.toHaveBeenCalled();
    vi.mocked(useActiveAccount).mockReturnValue({ activeUser: null } as never);
  });

  it("loads the cached copy when the server cannot be asked", async () => {
    draftsQueryFn.mockRejectedValue(new Error("502"));
    const { onDraftLoaded, onInvalidDraft } = openCached("list");
    await waitFor(() => expect(onDraftLoaded).toHaveBeenCalledTimes(1));
    expect(onDraftLoaded).toHaveBeenCalledWith(DRAFT);
    expect(onInvalidDraft).not.toHaveBeenCalled();
  });

  // The refreshed list, and later the editor's own saves, must not load it a second time
  // over what the author typed since.
  it("loads a draft once, whatever happens to the list afterwards", async () => {
    draftsQueryFn.mockResolvedValue([{ ...DRAFT, body: "from the server" }]);
    const { onDraftLoaded, queryClient, rerender } = openCached("list");
    await waitFor(() => expect(onDraftLoaded).toHaveBeenCalled());

    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: LIST });
      queryClient.setQueryData(LIST, [{ ...DRAFT, body: "saved" }]);
    });
    rerender();

    expect(onDraftLoaded).toHaveBeenCalledTimes(1);
  });
});
