import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockUseBroadcastMutation = vi.hoisted(() => vi.fn());

vi.mock("@/modules/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/core")>();
  return {
    ...actual,
    useBroadcastMutation: mockUseBroadcastMutation,
  };
});

import type { AuthContextV2 } from "@/modules/core";
import { useProposalVote } from "./use-proposal-vote";

describe("useProposalVote post-broadcast", () => {
  beforeEach(() => {
    mockUseBroadcastMutation.mockReset();
    mockUseBroadcastMutation.mockReturnValue({});
    vi.useFakeTimers();
  });
  afterEach(() => void vi.useRealTimers());

  // #2223: proposal votes sent activity type 150, which the points backend
  // does not accept (150 is its delegation-reward type), so every proposal
  // vote made a request that was always refused.
  it("records no points activity", async () => {
    const adapter = {
      recordActivity: vi.fn().mockResolvedValue(undefined),
      reportActivityFailure: vi.fn(),
      invalidateQueries: vi.fn().mockResolvedValue(undefined),
    };
    // A partial mock: the handler only uses the activity and cache hooks.
    useProposalVote("alice", { adapter } as unknown as AuthContextV2);
    const onBroadcast = mockUseBroadcastMutation.mock.calls[0][3];

    await onBroadcast(
      { id: "tx-1", block_num: 42 },
      { proposalIds: [1], approve: true },
    );
    // The votes are read again once a block has them.
    vi.runAllTimers();

    expect(adapter.recordActivity).not.toHaveBeenCalled();
    expect(adapter.reportActivityFailure).not.toHaveBeenCalled();
    expect(adapter.invalidateQueries).toHaveBeenCalled();
  });
});
