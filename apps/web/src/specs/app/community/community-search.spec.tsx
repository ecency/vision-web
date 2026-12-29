import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockCommunity, renderWithQueryClient } from "@/specs/test-utils";

type Answer = { results: unknown[]; scroll_id?: string };
const server = vi.hoisted(() => ({ search: vi.fn(), feed: vi.fn() }));
const router = vi.hoisted(() => ({ query: new URLSearchParams(), push: vi.fn() }));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useSearchParams: () => router.query,
  useRouter: () => ({ push: router.push })
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/utils/server-app-base", () => ({ getServerAppBase: async () => "https://ecency.com" }));
vi.mock("@/api/queries", () => ({ prefetchGetPostsFeedQuery: server.feed }));
vi.mock("@/core/caches", () => ({ getCommunityCache: () => ({ queryKey: ["community"] }) }));
vi.mock("@/core/react-query", async () => ({
  ...(await vi.importActual<object>("@/core/react-query")),
  prefetchRequired: async () => mockCommunity({ name: "hive-123456" })
}));
vi.mock("@/app/(dynamicPages)/community/[community]/_helpers", () => ({
  generateCommunityMetadata: vi.fn()
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components/profile-entries-layout", () => ({
  ProfileEntriesLayout: () => <p>feed</p>
}));
vi.mock(
  "@/app/(dynamicPages)/community/[community]/_components/community-content-infinite-list",
  () => ({ CommunityContentInfiniteList: () => null })
);
vi.mock("@/features/shared", async () => ({
  ...(await vi.importActual<object>("@/features/shared/detect-bottom")),
  ...(await vi.importActual<object>("@/features/shared/search-box")),
  LinearProgress: () => <p>loading</p>,
  SearchListItem: ({ res }: { res: { permlink: string } }) => <b data-testid="hit">{res.permlink}</b>
}));
vi.mock("@/features/shared/linear-progress", () => ({ LinearProgress: () => <p>loading</p> }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getSearchApiInfiniteQueryOptions: (q: string, sort: string) => ({
    queryKey: ["search", q, sort],
    queryFn: () => server.search(q),
    initialPageParam: undefined,
    getNextPageParam: (last: Answer) => last.scroll_id,
    enabled: !!q
  })
}));

import CommunityPostsPage from "@/app/(dynamicPages)/community/[community]/[tag]/page";

const open = async (q?: string) => {
  const query = q ? { q } : ({} as Record<string, string>);
  router.query = new URLSearchParams(query);
  return CommunityPostsPage({
    params: Promise.resolve({ community: "hive-123456", tag: "created" }),
    searchParams: Promise.resolve(query)
  });
};
const box = () => screen.getByRole<HTMLInputElement>("textbox");
const hits = () => screen.queryAllByTestId("hit").map((hit) => hit.textContent);
const found = (...permlinks: string[]): Answer => ({
  results: permlinks.map((permlink, id) => ({
    id,
    author: "bob",
    permlink,
    created_at: "2026-12-01T00:00:00"
  }))
});

describe("a search inside a community", () => {
  beforeEach(() => {
    server.search.mockReset();
    server.feed.mockReset().mockResolvedValue({ pages: [[]], pageParams: [""] });
    router.push.mockReset();
  });

  it("shows what was found there instead of the feed", async () => {
    server.search.mockImplementation(async (q) => found(q));
    const { rerender } = renderWithQueryClient(await open("coffee"));
    await waitFor(() => expect(hits()).toEqual(["coffee category:hive-123456"]));
    expect(screen.queryByText("feed")).toBeNull();
    expect(box().value).toBe("coffee");
    expect(server.feed).not.toHaveBeenCalled();

    // Another text is typed: the page stays, only the query changes.
    rerender(await open("tea & milk"));
    await waitFor(() => expect(hits()).toEqual(["tea & milk category:hive-123456"]));
  });

  it("says that nothing was found only once the search has answered", async () => {
    let answer: (value: Answer) => void = () => {};
    server.search.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    renderWithQueryClient(await open("coffee"));
    expect(screen.queryByText("g.no-matches")).toBeNull();
    expect(screen.getByText("loading")).toBeTruthy();
    await act(async () => answer(found()));
    await waitFor(() => expect(screen.getByText("g.no-matches")).toBeTruthy());
    expect(screen.queryByText("loading")).toBeNull();
  });

  it("does not call a search that failed one without results", async () => {
    server.search.mockRejectedValue(new Error("down"));
    renderWithQueryClient(await open("coffee"));
    await waitFor(() => expect(screen.getByText("search-comment.error-failed")).toBeTruthy());
    expect(screen.queryByText("g.no-matches")).toBeNull();
  });

  it("says that the next results could not be read, and tries again when asked to", async () => {
    // The end of the list is on the screen.
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private readonly tell: (entries: object[]) => void) {}
        observe = () => this.tell([{ isIntersecting: true, intersectionRatio: 1 }]);
        unobserve() {}
        disconnect() {}
      }
    );
    server.search
      .mockResolvedValueOnce({ ...found("rye"), scroll_id: "2" })
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(found("spelt"));
    renderWithQueryClient(await open("coffee"));
    await waitFor(() => expect(screen.getByText("g.list-rest-load-failed")).toBeTruthy());
    expect(hits()).toEqual(["rye"]);

    fireEvent.click(screen.getByText("g.try-again"));
    await waitFor(() => expect(hits()).toEqual(["rye", "spelt"]));
    expect(screen.queryByText("g.list-rest-load-failed")).toBeNull();
    vi.unstubAllGlobals();
  });

  describe("while somebody types", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());
    const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    const type = async (value: string, ms: number) => {
      fireEvent.change(box(), { target: { value } });
      await wait(ms);
    };

    it("keeps the box, its focus and what is typed on while the results come and go", async () => {
      server.search.mockResolvedValue(found("rye"));
      const { rerender } = renderWithQueryClient(await open());
      const input = box();
      input.focus();
      await type("rye bre", 2100);
      expect(router.push).toHaveBeenLastCalledWith("/created/hive-123456?q=rye%20bre");

      await type("rye bread", 500);
      rerender(await open("rye bre"));
      await wait(100);
      expect(hits()).toEqual(["rye"]);
      expect(box()).toBe(input);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe("rye bread");

      await wait(2000);
      expect(router.push).toHaveBeenLastCalledWith("/created/hive-123456?q=rye%20bread");
      rerender(await open("rye bread"));
      await type("", 2100);
      expect(router.push).toHaveBeenLastCalledWith("/created/hive-123456");
      rerender(await open());
      await wait(5000);
      expect(screen.getByText("feed")).toBeTruthy();
      expect(document.activeElement).toBe(input);
      expect(router.push).toHaveBeenCalledTimes(3);
    });

    it("follows the address, and does not ask for the same results again", async () => {
      server.search.mockResolvedValue(found("rye"));
      const { rerender } = renderWithQueryClient(await open("rye"));
      await wait(5000);
      rerender(await open("spelt"));
      await wait(5000);
      expect(box().value).toBe("spelt");
      expect(router.push).not.toHaveBeenCalled();
    });
  });
});
