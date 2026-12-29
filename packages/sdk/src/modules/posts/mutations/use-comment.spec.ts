import { describe, it, expect, vi, beforeEach } from "vitest";

const mockUseBroadcastMutation = vi.hoisted(() => vi.fn());

vi.mock("@/modules/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/core")>();
  return {
    ...actual,
    useBroadcastMutation: mockUseBroadcastMutation
  };
});

import type { AuthContextV2 } from "@/modules/core";
import { resolveContentActivityType, useComment } from "./use-comment";

describe("resolveContentActivityType", () => {
  it("earns post activity for a new top-level post", () => {
    expect(resolveContentActivityType({ parentAuthor: "" })).toBe(100);
  });

  it("earns comment activity for a new reply", () => {
    expect(resolveContentActivityType({ parentAuthor: "alice" })).toBe(110);
  });

  it("earns nothing when a post is edited", () => {
    expect(resolveContentActivityType({ parentAuthor: "", isUpdate: true })).toBeNull();
  });

  it("earns nothing when a reply is edited", () => {
    expect(resolveContentActivityType({ parentAuthor: "alice", isUpdate: true })).toBeNull();
  });

  it("still earns when isUpdate is explicitly false", () => {
    expect(resolveContentActivityType({ parentAuthor: "", isUpdate: false })).toBe(100);
  });
});

describe("useComment post-broadcast activity", () => {
  const makeAdapter = () => ({
    recordActivity: vi.fn().mockResolvedValue(undefined),
    reportActivityFailure: vi.fn(),
    invalidateQueries: vi.fn().mockResolvedValue(undefined)
  });

  // useBroadcastMutation is called with the post-broadcast handler in position 3.
  const runBroadcastHandler = async (
    adapter: ReturnType<typeof makeAdapter>,
    variables: unknown,
    result: unknown = { id: "tx-1", block_num: 42 }
  ) => {
    mockUseBroadcastMutation.mockReturnValue({});
    // A partial mock: the handler only uses the activity and cache hooks.
    useComment("alice", { adapter } as unknown as AuthContextV2);

    const onBroadcast = mockUseBroadcastMutation.mock.calls[0][3];
    await onBroadcast(result, variables);
  };

  const payload = {
    author: "alice",
    permlink: "a-post",
    parentAuthor: "",
    parentPermlink: "hive-125125",
    title: "t",
    body: "b",
    jsonMetadata: {}
  };

  beforeEach(() => {
    mockUseBroadcastMutation.mockReset();
  });

  it("records a post for a new top-level post", async () => {
    const adapter = makeAdapter();
    await runBroadcastHandler(adapter, payload);

    expect(adapter.recordActivity).toHaveBeenCalledWith(100, "tx-1", 42, "alice");
  });

  it("records a comment for a new reply", async () => {
    const adapter = makeAdapter();
    await runBroadcastHandler(adapter, { ...payload, parentAuthor: "bob" });

    expect(adapter.recordActivity).toHaveBeenCalledWith(110, "tx-1", 42, "alice");
  });

  it("records nothing when the payload is an update", async () => {
    const adapter = makeAdapter();
    await runBroadcastHandler(adapter, { ...payload, isUpdate: true });

    expect(adapter.recordActivity).not.toHaveBeenCalled();
  });

  it("still invalidates caches for an update", async () => {
    vi.useFakeTimers();
    const adapter = makeAdapter();
    await runBroadcastHandler(adapter, { ...payload, isUpdate: true });
    vi.advanceTimersByTime(4000);
    vi.useRealTimers();

    expect(adapter.invalidateQueries).toHaveBeenCalled();
  });

  // #2223: a broadcast result without a transaction id used to skip the
  // activity without any trace, losing the post reward silently.
  it("reports a post whose broadcast result has no transaction id", async () => {
    const adapter = makeAdapter();
    await runBroadcastHandler(adapter, payload, { success: true });

    expect(adapter.recordActivity).not.toHaveBeenCalled();
    expect(adapter.reportActivityFailure).toHaveBeenCalledWith({
      activityType: 100,
      reason: "missing-tx-id",
      resultKeys: ["success"],
      username: "alice"
    });
  });

  it("reports nothing for an update without a transaction id", async () => {
    const adapter = makeAdapter();
    await runBroadcastHandler(adapter, { ...payload, isUpdate: true }, {});

    expect(adapter.reportActivityFailure).not.toHaveBeenCalled();
  });
});
