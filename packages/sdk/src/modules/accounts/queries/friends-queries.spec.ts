import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { ConfigManager } from "@/modules/core";
import { getFriendsInfiniteQueryOptions } from "./get-friends-infinite-query-options";
import { getSearchFriendsQueryOptions } from "./get-search-friends-query-options";

const mockCallRPC = vi.hoisted(() => vi.fn());
vi.mock("@/modules/core/hive-tx", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  callRPC: mockCallRPC,
}));

const profile = (name: string) => ({ name, reputation: 60, active: "2026-01-01", metadata: { profile: {} } });

/** A node that knows who follows @good, newest first, and every account that exists. */
let followers: string[];
let accounts: string[];
let profiles: (names: string[]) => object[];
const node = async (method: string, params: any) => {
  switch (method) {
    case "condenser_api.get_followers": {
      const [following, start, , limit] = params;
      if (start !== null && !accounts.includes(start)) {
        throw new Error(`Account ${start} does not exist`);
      }
      const from = start === null ? 0 : followers.indexOf(start) + 1;
      return followers.slice(from, from + limit).map((follower) => ({ follower, following, what: ["blog"] }));
    }
    case "condenser_api.lookup_accounts":
      return [...accounts].sort().filter((name) => name >= params[0]).slice(0, params[1]);
    case "bridge.get_relationship_between_accounts":
      return { follows: params[1] === "good" && followers.includes(params[0]) };
    case "bridge.get_profiles":
      return profiles(params.accounts);
  }
};
const asked = (method: string) => mockCallRPC.mock.calls.filter(([name]) => name.endsWith(method)).length;

let client: QueryClient;
beforeEach(() => {
  mockCallRPC.mockReset().mockImplementation(node);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  ConfigManager.setQueryClient(client);
  followers = ["bob", "alice", "malik", "carol"];
  accounts = ["good", "ali", "ali-g", ...followers];
  profiles = (names) => names.map(profile);
});

describe("the search in followers", () => {
  const search = async (query: string) =>
    (await client.fetchQuery(getSearchFriendsQueryOptions("good", "followers", query))).map(({ name }) => name);

  it("finds the followers whose name holds the text", async () => {
    expect(await search("ali")).toEqual(["alice", "malik"]);
    expect(await search("@Alic")).toEqual(["alice"]);
    expect(await search("ali-g")).toEqual([]);
  });

  it("asks a node for nothing it needs no answer to", async () => {
    expect(await search(" @ ")).toEqual([]);
    expect(mockCallRPC).not.toHaveBeenCalled();
    expect(await search("nobody")).toEqual([]);
    expect(asked("get_profiles")).toBe(0);
  });

  it("reads the list once, not again for every letter", async () => {
    await search("a");
    await search("al");
    await search("ali");
    expect(asked("get_followers")).toBe(1);
  });

  it("reads on past the first page", async () => {
    followers = [...Array.from({ length: 2500 }, (_, i) => `f${i}`), "alice"];
    accounts = ["good", ...followers];
    expect(await search("ali")).toEqual(["alice"]);
    expect(asked("get_followers")).toBe(3);
  });

  it("does not read a very long list to its end, and asks about the accounts of that name instead", async () => {
    followers = [...Array.from({ length: 50_000 }, (_, i) => `f${i}`), "alice"];
    accounts = ["good", "ali-g", "alicia", ...followers];
    expect(await search("ali")).toEqual(["alice"]);
    expect(asked("get_followers")).toBeLessThanOrEqual(10);
  });

  it("keeps what it has found when the accounts of that name can not be asked about", async () => {
    followers = ["alice", ...Array.from({ length: 50_000 }, (_, i) => `f${i}`)];
    accounts = ["good", "ali-g", ...followers];
    mockCallRPC.mockImplementation(async (method: string, params: unknown) => {
      if (method === "bridge.get_relationship_between_accounts") throw new Error("no node");
      return node(method, params);
    });
    expect(await search("ali")).toEqual(["alice"]);
    // Nothing was found, so it is not known that there is nobody.
    await expect(search("ali-g")).rejects.toThrow("no node");
  });

  it("is an error when the node does not answer, not an empty result", async () => {
    mockCallRPC.mockRejectedValue(new Error("no node"));
    await expect(search("ali")).rejects.toThrow("no node");
  });
});

describe("the list of followers", () => {
  const read = async (limit: number) => {
    const { pages } = await client.fetchInfiniteQuery({
      ...getFriendsInfiniteQueryOptions("good", "followers", { limit }),
      pages: 10,
    });
    return pages.flat().map(({ name }) => name);
  };

  it("goes on with the last name of the list, whatever order the profiles come in", async () => {
    profiles = (names) => names.map(profile).reverse();
    expect(await read(2)).toEqual(followers);
  });

  it("does not end at a page with an account whose profile is missing", async () => {
    profiles = (names) => names.filter((name) => name !== "alice").map(profile);
    expect(await read(2)).toEqual(followers);
  });
});
