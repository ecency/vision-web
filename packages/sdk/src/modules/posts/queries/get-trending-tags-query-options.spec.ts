import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

const callRPC = vi.hoisted(() => vi.fn());
vi.mock("@/modules/core/hive-tx", () => ({ callRPC }));

import { QueryKeys } from "@/modules/core/query-keys";
import { getTrendingTagsQueryOptions } from "./get-trending-tags-query-options";
import { getTrendingTagsWithStatsQueryOptions } from "./get-trending-tags-with-stats-query-options";

it("a long list of tags is not answered with a short one that was read before", async () => {
  callRPC.mockImplementation(async (_method: string, [, limit]: [string, number]) =>
    Array.from({ length: limit }, (_, i) => ({ name: `tag-${i}` }))
  );
  const client = new QueryClient();
  await client.fetchInfiniteQuery(getTrendingTagsQueryOptions(2));
  const long = await client.fetchInfiniteQuery(getTrendingTagsQueryOptions(5));

  expect(long.pages[0]).toHaveLength(5);
  client.clear();
});

it("the key of the tags still starts all of them, and is not the one with statistics", () => {
  expect(getTrendingTagsQueryOptions(5).queryKey.slice(0, 2)).toEqual(QueryKeys.posts.trendingTags());
  expect(getTrendingTagsQueryOptions(5).queryKey).not.toEqual(
    getTrendingTagsWithStatsQueryOptions(5).queryKey
  );
});
