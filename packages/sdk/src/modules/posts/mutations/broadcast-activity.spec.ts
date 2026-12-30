import { beforeEach, describe, expect, it, vi } from "vitest";

const mockUseBroadcastMutation = vi.hoisted(() => vi.fn());

vi.mock("@/modules/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/core")>();
  return {
    ...actual,
    useBroadcastMutation: mockUseBroadcastMutation,
  };
});

import type { AuthContextV2 } from "@/modules/core";
import { useVote } from "./use-vote";
import { useReblog } from "./use-reblog";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const makeAdapter = () => ({
  recordActivity: vi.fn().mockResolvedValue(undefined),
  reportActivityFailure: vi.fn(),
  invalidateQueries: vi.fn().mockResolvedValue(undefined),
});

type MockAdapter = ReturnType<typeof makeAdapter>;
// A partial mock: the hooks only use the activity and cache hooks.
const authWith = (adapter: MockAdapter) =>
  ({ adapter }) as unknown as AuthContextV2;

// useBroadcastMutation receives the post-broadcast handler in position 3.
const handlerOf = (hook: () => unknown) => {
  mockUseBroadcastMutation.mockReturnValue({});
  hook();
  return mockUseBroadcastMutation.mock.calls[0][3] as (
    r: unknown,
    v: unknown,
  ) => Promise<void>;
};

const vote = { author: "bob", permlink: "a-post", weight: 10000, estimated: 0 };
const reblog = { author: "bob", permlink: "a-post" };

// #2223: a broadcast result without a transaction id skipped the activity with
// no trace. Every call site now reports it through the adapter instead.
describe.each([
  [
    "useVote",
    120,
    (adapter: MockAdapter) =>
      handlerOf(() => useVote("alice", authWith(adapter))),
    vote,
  ],
  [
    "useReblog",
    130,
    (adapter: MockAdapter) =>
      handlerOf(() => useReblog("alice", authWith(adapter))),
    reblog,
  ],
])(
  "%s post-broadcast activity",
  (_name, activityType, makeHandler, variables) => {
    beforeEach(() => {
      mockUseBroadcastMutation.mockReset();
    });

    it("records the activity with the transaction id", async () => {
      const adapter = makeAdapter();
      await makeHandler(adapter)({ id: "tx-1", block_num: 42 }, variables);
      await flush();

      expect(adapter.recordActivity).toHaveBeenCalledWith(
        activityType,
        "tx-1",
        42,
        "alice",
      );
      expect(adapter.reportActivityFailure).not.toHaveBeenCalled();
    });

    it("reports a broadcast result without a transaction id", async () => {
      const adapter = makeAdapter();
      await makeHandler(adapter)({ success: true }, variables);
      await flush();

      expect(adapter.recordActivity).not.toHaveBeenCalled();
      expect(adapter.reportActivityFailure).toHaveBeenCalledWith({
        activityType,
        reason: "missing-tx-id",
        resultKeys: ["success"],
        username: "alice",
      });
    });

    it("reports a request that failed after its retries", async () => {
      const adapter = makeAdapter();
      const error = Object.assign(new Error("Request failed with status 502"), {
        status: 502,
      });
      adapter.recordActivity.mockRejectedValue(error);
      await makeHandler(adapter)({ id: "tx-1" }, variables);
      await flush();

      expect(adapter.reportActivityFailure).toHaveBeenCalledWith({
        activityType,
        reason: "request-failed",
        status: 502,
        error,
        username: "alice",
      });
    });
  },
);

describe("useReblog that removes a reblog", () => {
  beforeEach(() => {
    mockUseBroadcastMutation.mockReset();
  });

  it("records no activity, only a new reblog is one", async () => {
    const adapter = makeAdapter();
    const handler = handlerOf(() => useReblog("alice", authWith(adapter)));

    await handler({ id: "tx-1", block_num: 42 }, { ...reblog, deleteReblog: true });
    await flush();

    expect(adapter.recordActivity).not.toHaveBeenCalled();
    expect(adapter.reportActivityFailure).not.toHaveBeenCalled();
  });
});
