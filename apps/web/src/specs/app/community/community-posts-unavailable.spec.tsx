import { act, fireEvent, screen } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "@/core/react-query";
import type { Entry } from "@/entities";
import { mockCommunity, mockEntry, renderWithQueryClient } from "@/specs/test-utils";

const nodes = vi.hoisted(() => ({ browser: vi.fn(), server: vi.fn() }));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), notFound: vi.fn() }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/utils/server-app-base", () => ({ getServerAppBase: async () => "https://ecency.com" }));
vi.mock("@/api/queries", async () => ({
  ...(await vi.importActual<object>("@/api/queries")),
  prefetchGetPostsFeedQuery: nodes.server
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getPostsRankedInfiniteQueryOptions: (sort: string, tag: string) => ({
    queryKey: ["ranked", sort, tag],
    queryFn: nodes.browser,
    initialPageParam: "",
    getNextPageParam: () => undefined
  }),
  getMutedUsersQueryOptions: () => ({
    queryKey: ["muted"],
    queryFn: async () => [],
    enabled: false
  })
}));
vi.mock("@/core/caches", () => ({ getCommunityCache: () => ({ queryKey: ["community"] }) }));
vi.mock("@/core/react-query", async () => ({
  ...(await vi.importActual<object>("@/core/react-query")),
  prefetchRequired: async () => mockCommunity({ name: "hive-123456" })
}));
vi.mock("@/app/(dynamicPages)/community/[community]/_helpers", () => ({
  generateCommunityMetadata: vi.fn()
}));
vi.mock("@/app/(dynamicPages)/community/[community]/_components/community-content-search", () => ({
  CommunityContentSearch: () => <input aria-label="search" />
}));
const list = vi.hoisted(() => ({
  EntryListContent: ({ entries }: { entries: Entry[] }) => (
    <>
      {entries.map(({ permlink }) => (
        <b key={permlink}>{permlink}</b>
      ))}
    </>
  )
}));
vi.mock("@/features/shared/entry-list-content", () => list);
vi.mock("@/features/shared/linear-progress", () => ({ LinearProgress: () => null }));
vi.mock("@/features/shared", async () => ({
  ...list,
  ...(await vi.importActual<object>("@/features/shared/detect-bottom")),
  EntryListContentLoading: () => <p>loading</p>,
  EntryListContentNoData: () => <p>no posts</p>
}));

import CommunityPage from "@/app/(dynamicPages)/community/[community]/page";
import CommunityTagPage from "@/app/(dynamicPages)/community/[community]/[tag]/page";

const params = Promise.resolve({ community: "hive-123456", tag: "created" });
const pages = [
  ["its first page", () => CommunityPage({ params })],
  ["one of its feeds", () => CommunityTagPage({ params, searchParams: Promise.resolve({}) })]
] as const;
const posts = (...permlinks: string[]) => permlinks.map((permlink) => mockEntry({ permlink }));
const shown = () => screen.queryAllByText(/^post-/).map((post) => post.textContent);
const settle = () =>
  act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
const open = async (page: () => Promise<React.ReactElement>) => {
  const queryClient = makeQueryClient();
  queryClient.setDefaultOptions({
    queries: { ...queryClient.getDefaultOptions().queries, retry: false }
  });
  renderWithQueryClient(await page(), { queryClient });
  await settle();
};

describe.each(pages)("a community, %s, whose posts the server could not read", (_, page) => {
  beforeEach(() => {
    nodes.browser.mockReset();
    nodes.server.mockReset().mockResolvedValue(undefined);
  });

  it("shows them once the browser has read them", async () => {
    nodes.browser.mockResolvedValue(posts("post-1", "post-2"));
    await open(page);
    expect(shown()).toEqual(["post-1", "post-2"]);
    expect(screen.queryByLabelText("search")).not.toBeNull();
  });

  it("offers to try again when the browser cannot read them either", async () => {
    nodes.browser.mockRejectedValueOnce(new Error("no node")).mockResolvedValue(posts("post-1"));
    await open(page);
    fireEvent.click(screen.getByRole("button", { name: "g.try-again" }));
    await settle();
    expect(shown()).toEqual(["post-1"]);
  });

  it("does not show a post twice when the server did read them", async () => {
    nodes.server.mockResolvedValue({ pages: [posts("post-1")], pageParams: [""] });
    nodes.browser.mockResolvedValue(posts("post-1"));
    await open(page);
    expect(shown()).toEqual(["post-1"]);
  });
});
