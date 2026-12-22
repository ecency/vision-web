import { act, screen, waitFor } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockCommunity, renderWithQueryClient } from "@/specs/test-utils";

type Answer = { results: unknown[]; scroll_id?: string };
const server = vi.hoisted(() => ({ search: vi.fn(), feed: vi.fn() }));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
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
vi.mock("@/app/(dynamicPages)/community/[community]/_components/community-content-search", () => ({
  CommunityContentSearch: () => <p>search box</p>
}));
vi.mock("@/features/shared", async () => ({
  ...(await vi.importActual<object>("@/features/shared/detect-bottom")),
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

const open = async (q: string) =>
  CommunityPostsPage({
    params: Promise.resolve({ community: "hive-123456", tag: "created" }),
    searchParams: Promise.resolve({ q })
  });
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
  });

  it("shows what was found there instead of the feed", async () => {
    server.search.mockImplementation(async (q) => found(q));
    const { rerender } = renderWithQueryClient(await open("coffee"));
    await waitFor(() => expect(hits()).toEqual(["coffee category:hive-123456"]));
    expect(screen.queryByText("feed")).toBeNull();
    expect(screen.getByText("search box")).toBeTruthy();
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
});
