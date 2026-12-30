import { type InfiniteData, QueryClient } from "@tanstack/react-query";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigManager } from "@/modules/core";
import { getGameStatusCheckQueryOptions } from "@/modules/games/queries";
import { getFragmentsQueryOptions } from "./get-fragments-query-options";
import { getPromotedPostsQuery } from "./get-promoted-posts-query-options";
import { getWavesByTagQueryOptions } from "./get-waves-by-tag-query-options";
import { getWavesFollowingQueryOptions } from "./get-waves-following-query-options";
import { getWavesTrendingTagsQueryOptions } from "./get-waves-trending-tags-query-options";

// One stub for all cases: the bound fetch of the SDK is kept from its first use.
let answer: { status: number; body: unknown };
vi.stubGlobal("fetch", vi.fn(async () => Response.json(answer.body, { status: answer.status })));
afterAll(() => void vi.unstubAllGlobals());

let client: QueryClient;
const read = (options: object): Promise<unknown> =>
  "getNextPageParam" in options
    ? client.fetchInfiniteQuery(options as never).then((data) => (data as InfiniteData<unknown>).pages)
    : client.fetchQuery(options as never);

beforeEach(() => {
  ConfigManager.setPrivateApiHost("https://ecency.example");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  client.clear();
});

const lists: [string, () => object, unknown][] = [
  ["the trending tags of waves", () => getWavesTrendingTagsQueryOptions(), []],
  ["the waves with a tag", () => getWavesByTagQueryOptions("ecency.waves", "hive"), [[]]],
  ["the waves of followed accounts", () => getWavesFollowingQueryOptions("ecency.waves", "alice"), [[]]],
  ["the promoted posts", () => getPromotedPostsQuery(), []],
  ["the snippets", () => getFragmentsQueryOptions("alice", "token"), []],
];

describe.each([
  ...lists,
  ["the state of the daily spin", () => getGameStatusCheckQueryOptions("alice", "token", "spin")],
] as [string, () => object][])("a failed read of %s", (_name, options) => {
  it.each([
    ["an error with a reason", 500, { message: "Something went wrong" }],
    ["an error with an empty list", 502, []],
  ])("is an error and not data when the answer is %s", async (_answer, status, body) => {
    answer = { status, body };
    const query = options();

    await expect(read(query)).rejects.toThrow(String(status));
    expect(client.getQueryData((query as { queryKey: string[] }).queryKey)).toBeUndefined();
  });
});

it.each(lists)("%s can be empty", async (_name, options, nothing) => {
  answer = { status: 200, body: [] };
  await expect(read(options())).resolves.toEqual(nothing);
});

it("promoted posts that are no list are an error", async () => {
  answer = { status: 200, body: { message: "Something went wrong" } };
  await expect(read(getPromotedPostsQuery())).rejects.toThrow("promoted");
});
