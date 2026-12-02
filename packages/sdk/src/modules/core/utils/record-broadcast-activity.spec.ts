import { describe, expect, it, vi } from "vitest";
import { recordBroadcastActivity } from "./record-broadcast-activity";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const makeAdapter = (overrides: Record<string, unknown> = {}) => ({
  recordActivity: vi.fn().mockResolvedValue(undefined),
  reportActivityFailure: vi.fn(),
  ...overrides,
});

describe("recordBroadcastActivity (#2223)", () => {
  it("records the activity with the confirmation id", async () => {
    const adapter = makeAdapter();

    recordBroadcastActivity(
      adapter as any,
      100,
      { id: "tx-1", block_num: 42 },
      "alice",
    );
    await flush();

    // The broadcasting account, not whichever account is active when the
    // broadcast settles: the user may have switched or logged out meanwhile.
    expect(adapter.recordActivity).toHaveBeenCalledWith(
      100,
      "tx-1",
      42,
      "alice",
    );
    expect(adapter.reportActivityFailure).not.toHaveBeenCalled();
  });

  it("falls back to tx_id of an async broadcast result", async () => {
    const adapter = makeAdapter();

    recordBroadcastActivity(adapter as any, 120, {
      tx_id: "tx-2",
      status: "unknown",
    });
    await flush();

    expect(adapter.recordActivity).toHaveBeenCalledWith(
      120,
      "tx-2",
      undefined,
      undefined,
    );
  });

  it("reports a missing transaction id with the result key names only", async () => {
    const adapter = makeAdapter();

    recordBroadcastActivity(adapter as any, 100, {
      result: { secret: "value" },
      success: true,
    });
    await flush();

    expect(adapter.recordActivity).not.toHaveBeenCalled();
    expect(adapter.reportActivityFailure).toHaveBeenCalledWith({
      activityType: 100,
      reason: "missing-tx-id",
      resultKeys: ["result", "success"],
    });
  });

  // A key name is sent to the platform's log: only short identifier-like names
  // pass, at most ten, so a key that is itself data never leaves the device.
  it("drops result key names that are not plain identifiers", async () => {
    const adapter = makeAdapter();
    const result: Record<string, unknown> = {
      success: true,
      "5KSecretWif key": 1,
      "alice@example.com": 1,
      ["x".repeat(41)]: 1,
    };
    for (let i = 0; i < 12; i++) result[`k${i}`] = i;

    recordBroadcastActivity(adapter as any, 100, result);
    await flush();

    const keys = adapter.reportActivityFailure.mock.calls[0][0].resultKeys;
    expect(keys).toEqual([
      "success",
      "k0",
      "k1",
      "k2",
      "k3",
      "k4",
      "k5",
      "k6",
      "k7",
      "k8",
    ]);
  });

  it("reports a missing transaction id for an empty result", async () => {
    const adapter = makeAdapter();

    recordBroadcastActivity(adapter as any, 130, undefined);
    await flush();

    expect(adapter.reportActivityFailure).toHaveBeenCalledWith({
      activityType: 130,
      reason: "missing-tx-id",
      resultKeys: [],
    });
  });

  it("reports a failed request with its status", async () => {
    const error = Object.assign(new Error("Request failed with status 503"), {
      status: 503,
    });
    const adapter = makeAdapter({
      recordActivity: vi.fn().mockRejectedValue(error),
    });

    recordBroadcastActivity(adapter as any, 100, { id: "tx-1" });
    await flush();

    expect(adapter.reportActivityFailure).toHaveBeenCalledWith({
      activityType: 100,
      reason: "request-failed",
      status: 503,
      error,
    });
  });

  it("does nothing when the platform records no activity", async () => {
    const adapter = { reportActivityFailure: vi.fn() };

    recordBroadcastActivity(adapter as any, 100, { id: "tx-1" });
    recordBroadcastActivity(adapter as any, 100, {});
    await flush();

    expect(adapter.reportActivityFailure).not.toHaveBeenCalled();
  });

  it("never throws when the platform has no failure hook", async () => {
    const adapter = {
      recordActivity: vi.fn().mockRejectedValue(new Error("down")),
    };

    expect(() =>
      recordBroadcastActivity(adapter as any, 100, { id: "tx-1" }),
    ).not.toThrow();
    expect(() =>
      recordBroadcastActivity(adapter as any, 100, {}),
    ).not.toThrow();
    await flush();
  });

  it("never throws when the failure hook throws", async () => {
    const adapter = makeAdapter({
      recordActivity: vi.fn().mockRejectedValue(new Error("down")),
      reportActivityFailure: vi.fn(() => {
        throw new Error("telemetry down");
      }),
    });

    expect(() =>
      recordBroadcastActivity(adapter as any, 100, {}),
    ).not.toThrow();
    recordBroadcastActivity(adapter as any, 100, { id: "tx-1" });
    await flush();
    expect(adapter.reportActivityFailure).toHaveBeenCalledTimes(2);
  });

  // A hook typed as returning void may still be async; its rejection must not
  // surface as an unhandled rejection after the broadcast succeeded.
  it("handles a promise returned by an async failure hook", async () => {
    const returned = { then: vi.fn() };
    const adapter = makeAdapter({
      reportActivityFailure: vi.fn(() => returned),
    });

    recordBroadcastActivity(adapter as any, 100, {});
    await flush();

    expect(returned.then).toHaveBeenCalled();
  });

  it("never throws when recordActivity throws synchronously", async () => {
    const error = new Error("sync");
    const adapter = makeAdapter({
      recordActivity: vi.fn(() => {
        throw error;
      }),
    });

    expect(() =>
      recordBroadcastActivity(adapter as any, 100, { id: "tx-1" }),
    ).not.toThrow();
    await flush();
    expect(adapter.reportActivityFailure).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "request-failed", error }),
    );
  });
});
