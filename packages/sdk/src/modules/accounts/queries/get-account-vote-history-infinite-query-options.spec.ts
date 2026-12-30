import { describe, expect, it, vi, beforeEach } from "vitest";
import { QueryClient } from "@tanstack/react-query";

const { mockCallRPC, mockFallback } = vi.hoisted(() => ({ mockCallRPC: vi.fn(), mockFallback: vi.fn() }));
vi.mock("@/modules/core/hive-tx", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  callRPC: mockCallRPC,
  callRPCWithFallback: mockFallback,
}));

import { CONFIG } from "@/modules/core/config";
import { RPCError } from "@/hive-tx";
import { getAccountVoteHistoryInfiniteQueryOptions } from "./get-account-vote-history-infinite-query-options";

// Issue #2056: posts read through bridge v2 carry no active_votes. The vote
// history used that field to recognise a post and so listed nothing.
describe("getAccountVoteHistoryInfiniteQueryOptions with v2 posts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (CONFIG as any).queryClient = new QueryClient();
  });

  it("lists a voted post that has observer_vote and no active_votes", async () => {
    const now = new Date().toISOString().slice(0, 19);
    mockCallRPC.mockResolvedValue([
      [7, { timestamp: now, op: ["vote", { voter: "carol", author: "alice", permlink: "p", weight: 10000 }] }],
    ]);
    mockFallback.mockResolvedValue({
      result: {
        author: "alice",
        permlink: "p",
        stats: { total_votes: 2, gray: false, hide: false, flag_weight: 0 },
        observer_vote: null,
      },
      method: "bridge.get_post_v2",
    });

    const options = getAccountVoteHistoryInfiniteQueryOptions("carol");
    const page = await (options.queryFn as any)({ pageParam: { start: -1 } });

    expect(page.entries.map((e: any) => `${e.author}/${e.permlink}`)).toEqual(["alice/p"]);
  });
});

describe("getAccountVoteHistoryInfiniteQueryOptions paging", () => {
  let history: [number, { timestamp: string; op: unknown }][];

  /** A history of votes, the newest `daysAgo` of them at the end. */
  const votes = (daysAgo: number[]) =>
    daysAgo.map((days, num) => [
      num,
      {
        timestamp: new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 19),
        op: ["vote", { voter: "carol", author: "alice", permlink: `p${num}`, weight: 10000 }],
      },
    ]) as typeof history;

  /** Reads page after page the way the list does. */
  async function readAll() {
    const options = getAccountVoteHistoryInfiniteQueryOptions("carol", { limit: 20 }) as any;
    const permlinks: string[] = [];
    let pageParam = options.initialPageParam;
    for (let pages = 1; pageParam; pages++) {
      if (pages > 10) throw new Error("does not end");
      const page = await options.queryFn({ pageParam });
      permlinks.push(...page.entries.map((entry: any) => entry.permlink));
      pageParam = options.getNextPageParam(page);
    }
    return permlinks;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    (CONFIG as any).queryClient = new QueryClient();
    mockFallback.mockImplementation(async ({ params }: any) => ({
      result: { author: params.author, permlink: params.permlink, stats: {} },
      method: "bridge.get_post_v2",
    }));
    mockCallRPC.mockImplementation(async (_method: string, [, start, limit]: [string, number, number]) => {
      if (start >= 0 && start < limit - 1) throw new Error("start must be greater than or equal to limit-1");
      const end = start < 0 ? history.length : start + 1;
      return history.slice(Math.max(0, end - limit), end);
    });
  });

  it("lists every vote once and stops at the first one", async () => {
    history = votes(Array.from({ length: 45 }, () => 1));
    const permlinks = await readAll();
    expect(permlinks).toHaveLength(45);
    expect(new Set(permlinks).size).toBe(45);
    expect(mockCallRPC).toHaveBeenCalledTimes(3);
  });

  it("stops at votes older than the limit", async () => {
    history = votes([...Array.from({ length: 60 }, () => 9), ...Array.from({ length: 25 }, () => 1)]);
    expect(await readAll()).toHaveLength(25);
    expect(mockCallRPC).toHaveBeenCalledTimes(2);
  });

  describe("with a post that can not be read", () => {
    const failOn = (permlink: string, error: Error) => {
      const answer = mockFallback.getMockImplementation()!;
      mockFallback.mockImplementation(async (primary: any) => {
        if (primary.params.permlink === permlink) throw error;
        return answer(primary);
      });
    };

    it("lists the other ones when it was deleted", async () => {
      history = votes([1, 1, 1]);
      failOn("p1", new RPCError({ code: -32602, message: "Assert Exception:Post alice/p1 was deleted 1 time(s)" }));
      expect(await readAll()).toEqual(["p0", "p2"]);
    });

    it("fails when no node answered, instead of leaving the post out", async () => {
      history = votes([1, 1, 1]);
      failOn("p1", new Error("timeout"));
      await expect(readAll()).rejects.toThrow("timeout");
    });
  });

  it("asks once for an account that never voted", async () => {
    history = [];
    expect(await readAll()).toEqual([]);
    expect(mockCallRPC).toHaveBeenCalledTimes(1);
  });
});
