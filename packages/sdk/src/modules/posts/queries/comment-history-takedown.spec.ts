import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigManager } from "@/modules/core";
import { getCommentHistoryQueryOptions } from "./get-comment-history-query-options";
import { getDeletedEntryQueryOptions } from "./get-deleted-entry-query-options";

type QueryFn = (ctx: { signal?: AbortSignal }) => Promise<unknown>;

const run = (options: { queryFn?: unknown }) => (options.queryFn as QueryFn)({ signal: undefined });
const EMPTY = { meta: { count: 0 }, list: [] };

describe("stored versions of a listed post", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ meta: { count: 1 }, list: [{ body: "original" }] })));
    vi.stubGlobal("fetch", fetchMock);
    ConfigManager.setDmcaLists({ posts: ["@alice/listed"] });
  });

  afterEach(() => {
    ConfigManager.setDmcaLists({});
    vi.unstubAllGlobals();
  });

  it("are not requested for the edit history", async () => {
    expect(await run(getCommentHistoryQueryOptions("alice", "listed"))).toEqual(EMPTY);
    expect(await run(getCommentHistoryQueryOptions("@Alice", "Listed", true))).toEqual(EMPTY);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("are not requested for the deleted post screen", async () => {
    expect(await run(getDeletedEntryQueryOptions("@alice", "listed"))).toEqual(EMPTY);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("are requested for any other post", async () => {
    await run(getCommentHistoryQueryOptions("alice", "other"));
    await run(getDeletedEntryQueryOptions("alice", "other"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
