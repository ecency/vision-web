import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const callRPC = vi.hoisted(() => vi.fn());
vi.mock("@/modules/core/hive-tx", async (original) => ({
  ...(await original<typeof import("@/modules/core/hive-tx")>()),
  callRPC,
}));

import { getOutgoingRcDelegationsInfiniteQueryOptions } from "./get-outgoing-rc-delegations-infinite-query-options";

const name = (i: number) => `d${String(i).padStart(4, "0")}`;

describe("getOutgoingRcDelegationsInfiniteQueryOptions", () => {
  let count = 0;
  beforeEach(() => {
    callRPC.mockReset();
    callRPC.mockImplementation(async (_method: string, { start: [from, to], limit }: any) => {
      if (limit > 1000) throw new Error("limit exceeded");
      const all = Array.from({ length: count }, (_, i) => ({ from, to: name(i), delegated_rc: 1 }));
      return { rc_direct_delegations: all.filter((row) => row.to >= to).slice(0, limit) };
    });
  });

  it.each([
    [250, 100],
    [300, 100],
    [100, 100],
    [99, 100],
    [2100, 1000],
  ])("has all %i delegations, each once, with %i on a page", async (total, limit) => {
    count = total;
    const options = getOutgoingRcDelegationsInfiniteQueryOptions("alice", limit);
    const data = await new QueryClient().fetchInfiniteQuery({ ...options, pages: 10 });
    expect(data.pages.flat().map((row) => row.to)).toEqual(
      Array.from({ length: total }, (_, i) => name(i))
    );
    expect(
      options.getNextPageParam(data.pages.at(-1)!, data.pages, data.pageParams.at(-1)!, data.pageParams)
    ).toBeNull();
  });
});
