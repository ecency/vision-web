// @vitest-environment node
import React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The pages of a profile as the server renders them, with the real reading of the search.

const server = vi.hoisted(() => ({
  search: vi.fn(),
  feed: vi.fn(),
  pinned: vi.fn(async () => null)
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(), redirect: vi.fn() }));
vi.mock("@/api/queries", () => ({ prefetchGetPostsFeedQuery: server.feed }));
vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: {
    getEntryQueryByPath: () => ({ queryKey: ["pinned"], queryFn: server.pinned })
  }
}));
vi.mock("@/core/react-query", async () => ({
  ...(await vi.importActual<object>("@/core/react-query")),
  prefetchRequired: async () => ({ name: "alice", profile: {} })
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/_helpers", () => ({
  generateProfileMetadata: vi.fn(),
  pinnedPermlink: () => "pin"
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components", async () => ({
  ...(await vi.importActual<object>(
    "@/app/(dynamicPages)/profile/[username]/_components/profile-search-content"
  )),
  ProfileEntriesList: () => <p>feed</p>
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components/profile-entries-archive", () => ({
  ProfileEntriesArchive: () => null
}));
vi.mock("@/features/shared", () => ({
  SearchListItem: ({ res }: { res: { permlink: string } }) => <b>{res.permlink}</b>
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getSearchApiInfiniteQueryOptions: (q: string) => ({
    queryKey: ["search", q],
    queryFn: () => server.search(q),
    initialPageParam: undefined,
    getNextPageParam: () => undefined
  })
}));

import { makeQueryClient } from "@/core/react-query";
import ProfilePage from "@/app/(dynamicPages)/profile/[username]/page";
import SectionPage from "@/app/(dynamicPages)/profile/[username]/[section]/page";

type DegradedGlobal = { __ecencySsrDegraded?: { mark: (reason: string) => void } };
const mark = vi.fn();

const row = (permlink: string, created_at: string) => ({
  id: 1,
  author: "alice",
  permlink,
  created_at
});

describe.each([
  ["the profile", ProfilePage],
  ["a tab of the profile", SectionPage]
])("a search in %s", (_name, Page) => {
  const open = async (query?: string) => {
    const page = await Page({
      params: Promise.resolve({ username: "%40alice", section: "posts" }),
      searchParams: Promise.resolve({ query })
    });
    return renderToStaticMarkup(
      <QueryClientProvider client={makeQueryClient()}>{page}</QueryClientProvider>
    );
  };

  beforeEach(() => {
    mark.mockReset();
    server.search.mockReset();
    server.pinned.mockClear();
    (globalThis as DegradedGlobal).__ecencySsrDegraded = { mark };
  });
  afterEach(() => void delete (globalThis as DegradedGlobal).__ecencySsrDegraded);

  it("shows what was found, the newest first", async () => {
    server.search.mockResolvedValue({
      results: [row("old", "2026-01-01T00:00:00"), row("new", "2026-02-01T00:00:00")]
    });
    const html = await open("travel");
    expect(server.search).toHaveBeenCalledWith("travel author:alice type:post");
    expect(html).toContain("<b>new</b><b>old</b>");
    expect(html).not.toContain("feed");
    // The pinned post belongs to the feed.
    expect(server.pinned).not.toHaveBeenCalled();
  });

  it("says so when nothing was found, and shows no other posts", async () => {
    server.search.mockResolvedValue({ results: [] });
    const html = await open("zzzz");
    expect(html).toContain("g.no-matches");
    expect(html).not.toContain("feed");
    expect(mark).not.toHaveBeenCalled();
  });

  it("says so when it failed, and the page is kept by no shared cache", async () => {
    server.search.mockRejectedValue(new Error("Request failed with status 503"));
    const html = await open("travel");
    expect(html).toContain("search-comment.error-failed");
    expect(html).not.toContain("g.no-matches");
    expect(html).not.toContain("feed");
    expect(mark).toHaveBeenCalledWith("prefetch-error");
  });

  it("is not made without a text", async () => {
    expect(await open()).toContain("feed");
    expect(await open("")).toContain("feed");
    expect(server.search).not.toHaveBeenCalled();
    expect(server.pinned).toHaveBeenCalled();
  });
});
