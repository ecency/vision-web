import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { getBookmarksQueryOptions } from "./get-bookmarks-query-options";

const rows = Array.from({ length: 250 }, (_, i) => ({ _id: `${i}`, author: "bob", permlink: `p-${i}` }));

// Answers like the server: a page of the asked size, and only the newest ones without one.
const server = vi.fn(async (url: string, _init?: RequestInit) => {
  const params = new URL(url).searchParams;
  const limit = Math.min(Number(params.get("limit") ?? 20), 100);
  const offset = Number(params.get("offset") ?? 0);
  const data = rows.slice(offset, offset + limit);
  return new Response(
    JSON.stringify(
      params.get("format") === "wrapped"
        ? { data, pagination: { total: rows.length, limit, offset, has_next: offset + limit < rows.length } }
        : data
    )
  );
});
vi.stubGlobal("fetch", server);
afterAll(() => vi.unstubAllGlobals());
const answer = server.getMockImplementation()!;
beforeEach(() => void server.mockReset().mockImplementation(answer));

const read = (signal?: AbortSignal) =>
  (getBookmarksQueryOptions("alice", "code").queryFn as any)({ signal });

it("returns every bookmark, also those the first page of the server does not hold", async () => {
  const bookmarks = await read();
  expect(bookmarks.length).toBe(rows.length);
  expect(bookmarks).toEqual(rows);
  expect(server).toHaveBeenCalledTimes(3);
});

it("is an error when one of the pages can not be read, not a shorter list", async () => {
  server.mockImplementationOnce(answer);
  server.mockImplementationOnce(async () => new Response("{}", { status: 503 }));
  await expect(read()).rejects.toThrow("503");
});

it("stops asking once nobody waits for the list any more", async () => {
  const { signal } = new AbortController();
  await read(signal);
  expect(server.mock.calls.map(([, init]) => init?.signal)).toEqual([signal, signal, signal]);
});

it("ends with an empty page, also when that one promises more", async () => {
  server.mockImplementationOnce(answer);
  server.mockImplementation(async () => {
    if (server.mock.calls.length > 5) throw new Error("asked without end");
    const pagination = { total: 250, limit: 100, offset: 100, has_next: true };
    return new Response(JSON.stringify({ data: [], pagination }));
  });
  expect(await read()).toHaveLength(100);
});
