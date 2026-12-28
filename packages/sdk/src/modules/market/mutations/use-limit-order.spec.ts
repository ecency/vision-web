import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockUseBroadcastMutation = vi.hoisted(() => vi.fn());
vi.mock("@/modules/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/core")>();
  return { ...actual, useBroadcastMutation: mockUseBroadcastMutation };
});

import { QueryKeys } from "@/modules/core";
import type { AuthContextV2 } from "@/modules/core/types";
import { useLimitOrderCancel } from "./use-limit-order-cancel";
import { useLimitOrderCreate } from "./use-limit-order-create";

// An order is accepted before it is in a block: read at once, the list is the one before it.
describe.each([
  ["placing", useLimitOrderCreate],
  ["cancelling", useLimitOrderCancel]
])("%s an order", (_name, useOrder) => {
  const invalidateQueries = vi.fn();
  const succeed = (mode?: "sync") => {
    (useOrder as typeof useLimitOrderCancel)("alice", { adapter: { invalidateQueries } } as unknown as AuthContextV2, mode);
    return mockUseBroadcastMutation.mock.calls[0][3]() as Promise<void>;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    mockUseBroadcastMutation.mockReset();
    invalidateQueries.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("reads the open orders again once it is in a block", async () => {
    await succeed();
    expect(invalidateQueries).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4000);
    expect(invalidateQueries.mock.calls[0][0]).toContainEqual(QueryKeys.wallet.openOrders("alice"));
  });

  it("at once when the broadcast waited for the block", async () => {
    await succeed("sync");
    expect(invalidateQueries).toHaveBeenCalledTimes(1);
  });
});
