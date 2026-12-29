import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const broadcast = vi.hoisted(() => vi.fn((..._args: unknown[]) => ({})));
vi.mock("@/modules/core/mutations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/core/mutations")>()),
  useBroadcastMutation: broadcast
}));
vi.mock("@/modules/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/core")>()),
  useBroadcastMutation: broadcast
}));

import {
  useMutePost,
  usePinPost,
  useRegisterCommunityRewards,
  useSetCommunityRole,
  useSubscribeCommunity,
  useUnsubscribeCommunity,
  useUpdateCommunity
} from "@/modules/communities";
import { useSetLastRead } from "@/modules/notifications";
import { useComment, useCrossPost, useDeleteComment, usePromote, useUpdateReply } from "@/modules/posts";
import { useBoostPlus, useRcDelegation } from "@/modules/promotions";
import { useProposalCreate, useProposalVote } from "@/modules/proposals";
import type { AuthContextV2 } from "@/modules/core/types";
import { useWitnessProxy, useWitnessVote } from "@/modules/witnesses";
import type { BroadcastMode } from "./use-broadcast-mutation";

const variables = {
  author: "alice",
  permlink: "re-bob",
  parentAuthor: "bob",
  parentPermlink: "a-post",
  title: "",
  body: "text",
  jsonMetadata: {},
  account: "bob",
  community: "hive-1",
  name: "hive-1"
};

type Hook = (auth: AuthContextV2, mode?: BroadcastMode) => unknown;
const hooks: [string, Hook][] = [
  ["a comment", (auth, mode) => useComment("alice", auth, mode)],
  ["an edited comment", (auth, mode) => useUpdateReply("alice", auth, mode)],
  ["a deleted comment", (auth, mode) => useDeleteComment("alice", auth, mode)],
  ["a cross post", (auth, mode) => useCrossPost("alice", auth, mode)],
  ["a promoted post", (auth, mode) => usePromote("alice", auth, mode)],
  ["a witness proxy", (auth, mode) => useWitnessProxy("alice", auth, mode)],
  ["a witness vote", (auth, mode) => useWitnessVote("alice", auth, mode)],
  ["a proposal vote", (auth, mode) => useProposalVote("alice", auth, mode)],
  ["a proposal", (auth, mode) => useProposalCreate("alice", auth, mode)],
  ["a boost", (auth, mode) => useBoostPlus("alice", auth, mode)],
  ["rented credits", (auth, mode) => useRcDelegation("alice", auth, mode)],
  ["read notifications", (auth, mode) => useSetLastRead("alice", auth, mode)],
  ["a joined community", (auth, mode) => useSubscribeCommunity("alice", auth, mode)],
  ["a left community", (auth, mode) => useUnsubscribeCommunity("alice", auth, mode ?? "async")],
  ["a muted post", (auth, mode) => useMutePost("alice", auth, mode ?? "async")],
  ["a pinned post", (auth, mode) => usePinPost("alice", auth, mode)],
  ["a team role", (auth, mode) => useSetCommunityRole("hive-1", "alice", auth, mode)],
  ["community settings", (auth, mode) => useUpdateCommunity("hive-1", "alice", auth, mode)],
  ["community rewards", (auth, mode) => useRegisterCommunityRewards("alice", auth, mode)]
];

// An answer to the broadcast only says that a node took the operation. Read again at that moment,
// the chain still gives the state from before, and nothing reads it a second time.
describe("what is read again after an operation", () => {
  const invalidateQueries = vi.fn(async () => {});
  const auth = { adapter: { invalidateQueries } } as unknown as AuthContextV2;
  const sent = (use: Hook, mode?: BroadcastMode) => {
    use(auth, mode);
    const onSuccess = broadcast.mock.calls.at(-1)![3] as (r: unknown, v: unknown) => unknown;
    return onSuccess({ id: "tx" }, variables);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    invalidateQueries.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it.each(hooks)("waits for a block: %s", async (_name, use) => {
    await sent(use);
    expect(invalidateQueries).not.toHaveBeenCalled();

    vi.advanceTimersByTime(4000);
    expect(invalidateQueries).toHaveBeenCalledTimes(1);
  });

  it.each(hooks)("does not wait when the block is known: %s", async (_name, use) => {
    await sent(use, "sync");
    expect(invalidateQueries).toHaveBeenCalledTimes(1);
  });
});
