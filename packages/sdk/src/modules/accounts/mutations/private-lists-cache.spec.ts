import { beforeEach, describe, expect, it, vi } from "vitest";
import { MutationObserver, QueryClient, QueryObserver } from "@tanstack/react-query";
import { ConfigManager, QueryKeys } from "@/modules/core";
import { useBookmarkAdd, useBookmarkDelete } from "./bookmarks";
import { useAccountFavoriteDelete } from "./favorites";

// The hooks only hand their options to useMutation, so those are run here.
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMutation: (options: unknown) => options,
}));

/** The answers of the service, in the order of the requests. */
let answers: ((answer: unknown) => void)[];
// The SDK keeps the first one it sees.
vi.stubGlobal("fetch", () => new Promise((resolve) => answers.push((body) => resolve(Response.json(body)))));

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
  beforeEach(() => {
    answers = [];
    [all, pages].forEach((key) => client.setQueryData(key, []));
  });
  const change = () => new MutationObserver(client, mutation).mutate({} as never);
  const asked = (n: number) => vi.waitFor(() => expect(answers).toHaveLength(n));

  it("takes over the list in the answer, and only the pages are out of date", async () => {
    const done = change();
    await asked(1);
    answers[0](rows);
    await done;
    expect(client.getQueryData(all)).toEqual(rows);
    expect(isOld()).toEqual([false, true]);
  });

  it("is not undone by a list that was asked for before", async () => {
    let answer = (_rows: object[]) => {};
    const queryFn = () => new Promise<object[]>((resolve) => (answer = resolve));
    const read = client.fetchQuery({ queryKey: all, queryFn }).catch(noop);
    const done = change();
    await asked(1);
    answers[0](rows);
    await done;
    answer([]);
    await read;
    expect(client.getQueryData(all)).toEqual(rows);
  });

  it("makes both lists out of date when the answer has none", async () => {
    const done = change();
    await asked(1);
    answers[0]({ message: "Duplicate" });
    await done;
    expect(client.getQueryData(all)).toEqual([]);
    expect(isOld()).toEqual([true, true]);
  });

  it("has the list read again when another change was on its way, as the answers may come in any order", async () => {
    const both = [change(), change()];
    await asked(2);
    answers[1]([...rows, { _id: "2", author: "carol", permlink: "q" }]);
    await both[1];
    answers[0](rows);
    await both[0];
    expect(isOld()).toEqual([true, true]);

    // The next one is on its own again.
    const done = change();
    await asked(3);
    answers[2](rows);
    await done;
    expect(client.getQueryData(all)).toEqual(rows);
    expect(isOld()[0]).toBe(false);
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
