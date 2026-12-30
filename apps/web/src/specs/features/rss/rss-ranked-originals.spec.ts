// @vitest-environment node
import { expect, it, vi } from "vitest";

const { getPostsRankedInfiniteQueryOptions } = vi.hoisted(() => ({
  getPostsRankedInfiniteQueryOptions: vi.fn((..._args: unknown[]) => ({}))
}));
vi.mock("@ecency/sdk", () => ({
  ConfigManager: { setDmcaLists: vi.fn() },
  getPostsRankedInfiniteQueryOptions
}));
vi.mock("@/core/react-query", () => ({
  getQueryClient: () => ({ fetchInfiniteQuery: async () => ({ pages: [[]] }) })
}));

import { CommunityRssHandler } from "@/features/rss/community-rss-handler";
import { FeedRssHandler } from "@/features/rss/feed-rss-handler";

// A feed item is made of the post itself, so the originals of cross-posts are not read.
it.each([
  ["a community", () => new CommunityRssHandler("/x", "hive-1", "created")],
  ["a tag", () => new FeedRssHandler("/x", "created", "photography")]
])("the feed of %s reads no originals", async (_, make) => {
  getPostsRankedInfiniteQueryOptions.mockClear();
  await (make() as unknown as { fetchData(): Promise<unknown> }).fetchData();
  expect(getPostsRankedInfiniteQueryOptions.mock.calls[0]?.[5]).toEqual({ resolvePosts: false });
});
