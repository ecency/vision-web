import { describe, expect, it, vi } from "vitest";
import type { PlatformAdapter } from "../types/platform-adapter";
import { recordBroadcastActivity } from "./record-broadcast-activity";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

// A partial mock: the helper only uses the activity hooks.
const asAdapter = (mock: object) => mock as unknown as PlatformAdapter;

const makeAdapter = (overrides: Record<string, unknown> = {}) => ({
  recordActivity: vi.fn().mockResolvedValue(undefined),
  reportActivityFailure: vi.fn(),
  ...overrides,
});

describe("recordBroadcastActivity (#2223)", () => {
  it("records the activity with the confirmation id", async () => {
    const adapter = makeAdapter();

    recordBroadcastActivity(
      asAdapter(adapter),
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

  it("names the broadcasting account in a failure report", async () => {
    const adapter = makeAdapter({
      recordActivity: vi.fn().mockRejectedValue(new Error("down")),
    });

    recordBroadcastActivity(asAdapter(adapter), 100, {}, "alice");
    recordBroadcastActivity(asAdapter(adapter), 100, { id: "tx-1" }, "alice");
    await flush();

    expect(adapter.reportActivityFailure).toHaveBeenCalledTimes(2);
    for (const [failure] of adapter.reportActivityFailure.mock.calls) {
      expect(failure.username).toBe("alice");
    }
  });

  it("falls back to tx_id of an async broadcast result", async () => {
    const adapter = makeAdapter();

    recordBroadcastActivity(asAdapter(adapter), 120, {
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

    recordBroadcastActivity(asAdapter(adapter), 100, {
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

  // A key name is sent to the platform's log: only known broadcast result
  // fields are named, anything else is counted, so a key that is itself data
  // (a token, an address) never leaves the device.
  it("names only known result fields and counts the rest", async () => {
    const adapter = makeAdapter();

    recordBroadcastActivity(asAdapter(adapter), 100, {
      success: true,
      result: {},
      a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4: 1,
      "alice@example.com": 1,
    });
    await flush();

    expect(adapter.reportActivityFailure).toHaveBeenCalledWith({
      activityType: 100,
      reason: "missing-tx-id",
      resultKeys: ["success", "result", "+2 other"],
    });
  });

  it("reports a missing transaction id for an empty result", async () => {
    const adapter = makeAdapter();

    recordBroadcastActivity(asAdapter(adapter), 130, undefined);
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

    recordBroadcastActivity(asAdapter(adapter), 100, { id: "tx-1" });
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

    recordBroadcastActivity(asAdapter(adapter), 100, { id: "tx-1" });
    recordBroadcastActivity(asAdapter(adapter), 100, {});
    await flush();

    expect(adapter.reportActivityFailure).not.toHaveBeenCalled();
  });

  it("never throws when the platform has no failure hook", async () => {
    const adapter = {
      recordActivity: vi.fn().mockRejectedValue(new Error("down")),
    };

    expect(() =>
      recordBroadcastActivity(asAdapter(adapter), 100, { id: "tx-1" }),
    ).not.toThrow();
    expect(() =>
      recordBroadcastActivity(asAdapter(adapter), 100, {}),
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
      recordBroadcastActivity(asAdapter(adapter), 100, {}),
    ).not.toThrow();
    recordBroadcastActivity(asAdapter(adapter), 100, { id: "tx-1" });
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

    recordBroadcastActivity(asAdapter(adapter), 100, {});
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
      recordBroadcastActivity(asAdapter(adapter), 100, { id: "tx-1" }),
    ).not.toThrow();
    await flush();
    expect(adapter.reportActivityFailure).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "request-failed", error }),
    );
  });
});
