import { describe, expect, it, vi } from "vitest";

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@/utils/parse-asset")),
  ...(await vi.importActual<Record<string, unknown>>("@/utils/parse-date"))
}));

import type { Entry, Vote } from "@/entities";
import { prepareVotes } from "@/features/shared/entry-vote-btn/utils/prepare-votes";

const votes = [
  { voter: "alice", rshares: 300, percent: 10000, time: "2026-12-01T00:00:00" },
  { voter: "bob", rshares: 100, percent: 5000, time: "2026-12-01T00:00:00" }
] as unknown as Vote[];

const rewards = (entry: Partial<Entry>) =>
  prepareVotes(entry as Entry, votes).map((vote) => vote.reward);

const paid = {
  author_payout_value: "0.000 HBD",
  curator_payout_value: "0.000 HBD"
} as Partial<Entry>;

describe("prepareVotes", () => {
  it("shares the payout once right after an own vote", () => {
    // What the cache holds after a vote: the old payout plus the estimate.
    const payout = 1.2 + 0.01234;
    const [alice, bob] = rewards({ ...paid, payout, pending_payout_value: String(payout) });

    expect(alice + bob).toBeCloseTo(payout, 5);
    expect(alice).toBeCloseTo((payout * 3) / 4, 5);
  });

  it("shares the payout of a post as the node gives it", () => {
    const [alice, bob] = rewards({ ...paid, payout: 4, pending_payout_value: "4.000 HBD" });

    expect([alice, bob]).toEqual([3, 1]);
  });

  it("adds up the three values when there is no payout number", () => {
    const [alice, bob] = rewards({
      payout: 0,
      pending_payout_value: "0.000 HBD",
      author_payout_value: "3.000 HBD",
      curator_payout_value: "1.000 HBD"
    });

    expect([alice, bob]).toEqual([3, 1]);
  });
});
