import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { ConfigManager, QueryKeys } from "@/modules/core";
import { useBookmarkAdd, useBookmarkDelete } from "./bookmarks";
import { useAccountFavoriteDelete } from "./favorites";

// The hooks only hand their options to useMutation, so those are run here.
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMutation: (options: unknown) => options,
}));

const noop = () => {};
let client: QueryClient;
beforeEach(() => {
  client = new QueryClient();
  ConfigManager.setQueryClient(client);
});

describe.each([
  ["adding", useBookmarkAdd("alice", "code", noop, noop) as any],
  ["removing", useBookmarkDelete("alice", "code", noop, noop) as any],
])("%s a bookmark", (_name, mutation) => {
  const all = QueryKeys.accounts.bookmarks("alice");
  const pages = QueryKeys.accounts.bookmarksInfinite("alice", 10);
  const isOld = () => [all, pages].map((key) => client.getQueryState(key)?.isInvalidated);
  const rows = [{ _id: "1", author: "bob", permlink: "p" }];
  beforeEach(() => [all, pages].forEach((key) => client.setQueryData(key, [])));

  it("takes over the list in the answer, and only the pages are out of date", async () => {
    await mutation.onSuccess(rows);
    expect(client.getQueryData(all)).toEqual(rows);
    expect(isOld()).toEqual([false, true]);
  });

  it("is not undone by a list that was asked for before", async () => {
    let answer = (_rows: object[]) => {};
    const queryFn = () => new Promise<object[]>((resolve) => (answer = resolve));
    const read = client.fetchQuery({ queryKey: all, queryFn }).catch(noop);
    const done = mutation.onSuccess(rows);
    answer([]);
    await Promise.all([read, done]);
    expect(client.getQueryData(all)).toEqual(rows);
  });

  it("makes both lists out of date when the answer has none", async () => {
    await mutation.onSuccess({ message: "Duplicate" });
    expect(client.getQueryData(all)).toEqual([]);
    expect(isOld()).toEqual([true, true]);
  });
});

describe("a favorite that could not be deleted", () => {
  const checkKey = QueryKeys.accounts.checkFavorite("alice", "bob");
  const mutation = useAccountFavoriteDelete("alice", "code", noop, noop) as any;
  const fail = async () => {
    const context = await mutation.onMutate("bob");
    expect(client.getQueryData(checkKey)).toBe(false);
    mutation.onError(new Error("401"), "bob", context);
  };

  it("is not remembered as no favorite when it was not known before", async () => {
    await fail();
    expect(client.getQueryData(checkKey)).toBeUndefined();
  });

  it("is asked for again when a button shows it", async () => {
    const queryFn = vi.fn(async () => true);
    const stop = new QueryObserver(client, { queryKey: checkKey, queryFn }).subscribe(noop);
    await fail();
    await vi.waitFor(() => expect(client.getQueryData(checkKey)).toBe(true));
    stop();
  });

  it("is a favorite again when it was known as one", async () => {
    client.setQueryData(checkKey, true);
    await fail();
    expect(client.getQueryData(checkKey)).toBe(true);
  });
});
