import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { CONFIG } from "@/modules/core/config";
import {
  getAccountRecoveriesQueryOptions,
  getBookmarksQueryOptions,
  getFavoritesQueryOptions,
} from "./queries";
import { useBookmarkAdd, useBookmarkDelete } from "./mutations/bookmarks";
import { useAccountFavoriteAdd, useAccountFavoriteDelete } from "./mutations/favorites";

// The hooks only hand their options to useMutation, so those are run here.
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMutation: (options: unknown) => options,
}));

// One function for the whole file: the SDK binds the fetch it finds on its first call.
const server = vi.fn();
vi.stubGlobal("fetch", server);
const answer = (status: number, body: unknown) =>
  server.mockImplementation(async () => new Response(JSON.stringify(body), { status }));
const REFUSAL = { code: 1, message: "Unauthorized" };

beforeEach(() => {
  (CONFIG as any).queryClient = new QueryClient();
});
afterAll(() => vi.unstubAllGlobals());

describe("a list the server refused", () => {
  it.each([
    ["bookmarks", getBookmarksQueryOptions("alice", "code")],
    ["favorites", getFavoritesQueryOptions("alice", "code")],
    ["recoveries", getAccountRecoveriesQueryOptions("alice", "code")],
  ])("is an error, not a list: %s", async (_name, options) => {
    const read = () => (options.queryFn as any)({});
    answer(401, REFUSAL);
    await expect(read()).rejects.toThrow("401");
    answer(200, [{ _id: "1" }]);
    expect(await read()).toEqual([{ _id: "1" }]);
  });
});

describe("a change the server refused", () => {
  const noop = () => {};
  const add = useBookmarkAdd("alice", "code", noop, noop) as any;
  const remove = useBookmarkDelete("alice", "code", noop, noop) as any;
  const favorite = useAccountFavoriteAdd("alice", "code", noop, noop) as any;
  const unfavorite = useAccountFavoriteDelete("alice", "code", noop, noop) as any;
  const post = { author: "bob", permlink: "p" };

  it.each([
    ["adding a bookmark", add, post],
    ["removing a bookmark", remove, "1"],
    ["adding a favorite", favorite, "bob"],
    ["removing a favorite", unfavorite, "bob"],
  ])("is reported as failed: %s", async (_name, mutation, variables) => {
    answer(406, REFUSAL);
    await expect(mutation.mutationFn(variables)).rejects.toThrow("406");
    answer(200, []);
    expect(await mutation.mutationFn(variables)).toEqual([]);
  });

  // The list on this device was behind: what was asked for is true already.
  it.each([
    ["a bookmark that is there", add, post, 409],
    ["a favorite that is there", favorite, "bob", 409],
    ["a bookmark that is gone", remove, "1", 404],
    ["a favorite that is gone", unfavorite, "bob", 404],
  ])("is no failure when there was nothing to change: %s", async (_name, mutation, variables, status) => {
    answer(status, REFUSAL);
    await expect(mutation.mutationFn(variables)).resolves.toBeDefined();
  });
});
