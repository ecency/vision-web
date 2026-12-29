import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const callRPC = vi.hoisted(() => vi.fn());
vi.mock("@/modules/core/hive-tx", async (original) => ({
  ...(await original<typeof import("@/modules/core/hive-tx")>()),
  callRPC,
}));

import { getProposalVotesInfiniteQueryOptions } from "./get-proposal-votes-query-options";

const PROPOSAL = 7;
const OTHER = 8;
let votes: { id: number; voter: string; proposal: { proposal_id: number } }[];

/** A node: starts at the voter it is given, that one included, and has no more than 1000 rows. */
function node(method: string, params: any[]) {
  if (method === "condenser_api.get_accounts") {
    return params[0].map((name: string) => ({ name }));
  }
  const [[proposalId, start], limit] = params;
  if (limit > 1000) throw new Error("limit exceeded");
  return votes
    .filter(
      ({ voter, proposal: { proposal_id: id } }) =>
        id > proposalId || (id === proposalId && voter >= start)
    )
    .slice(0, limit);
}

const voter = (i: number) => `v${String(i).padStart(4, "0")}`;

async function readAll(limit: number, from = "") {
  const options = getProposalVotesInfiniteQueryOptions(PROPOSAL, from, limit);
  const data = await new QueryClient().fetchInfiniteQuery({ ...options, pages: 20 });
  return {
    names: data.pages.flat().map((row) => row.voter),
    pages: data.pages.length,
    next: options.getNextPageParam(data.pages.at(-1)!, data.pages, data.pageParams.at(-1)!, data.pageParams),
  };
}

describe("getProposalVotesInfiniteQueryOptions", () => {
  beforeEach(() => {
    callRPC.mockReset();
    callRPC.mockImplementation(async (method: string, params: any[]) => node(method, params));
  });

  const has = (count: number) => {
    votes = [
      ...Array.from({ length: count }, (_, i) => ({ id: i, voter: voter(i), proposal: { proposal_id: PROPOSAL } })),
      // The node goes on with the next proposal.
      ...Array.from({ length: 5 }, (_, i) => ({ id: 9000 + i, voter: voter(i), proposal: { proposal_id: OTHER } })),
    ];
  };

  it.each([
    ["ends in the middle of a page", 5, 2],
    ["ends with a page", 6, 2],
    ["is one full page", 3, 3],
    ["is as long as the node allows, and one more", 1001, 1000],
    ["goes on after the longest page", 2500, 1000],
  ])("has every voter once, and an end, when the list %s", async (_name, count, limit) => {
    has(count);
    const { names, next } = await readAll(limit);
    expect(names).toEqual(Array.from({ length: count }, (_, i) => voter(i)));
    expect(next).toBeUndefined();
  });

  it("starts with the voter it was asked for", async () => {
    has(5);
    expect((await readAll(2, voter(2))).names).toEqual([voter(2), voter(3), voter(4)]);
    // The vote button: is this account among the voters?
    expect(await readAll(1, voter(2))).toEqual({ names: [voter(2)], pages: 1, next: undefined });
  });
});
