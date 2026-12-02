import { beforeEach, describe, expect, it, vi } from "vitest";
import { usrActivity } from "@ecency/sdk";

const sentry = vi.hoisted(() => ({ captureMessage: vi.fn() }));
vi.mock("@/core/sentry/lazy-sentry", () => ({ sentry }));

const tokens = vi.hoisted(() => ({
  stored: "code" as string | undefined,
  fresh: "code" as string | undefined,
  others: {} as Record<string, string | undefined>
}));
vi.mock("@/utils/user-token", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/user-token")>()),
  getAccessToken: vi.fn(() => tokens.stored),
  ensureValidTokenWithin: vi.fn(async (username: string) =>
    username === "alice" ? tokens.fresh : tokens.others[username]
  )
}));

import { createWebBroadcastAdapter } from "@/providers/sdk/web-broadcast-adapter";
import * as ls from "@/utils/local-storage";

// #2223: a lost points activity used to end in console.warn only.
describe("web adapter points activity", () => {
  beforeEach(() => {
    window.localStorage.clear();
    ls.set("active_user", "alice");
    tokens.stored = "code";
    tokens.fresh = "code";
    tokens.others = {};
    sentry.captureMessage.mockReset();
    vi.mocked(usrActivity).mockReset();
  });

  it("sends the activity with the session code", async () => {
    vi.mocked(usrActivity).mockResolvedValue(undefined);
    const adapter = createWebBroadcastAdapter();

    await adapter.recordActivity!(100, "tx-1", 42);

    expect(usrActivity).toHaveBeenCalledWith("code", 100, undefined, "tx-1");
  });

  // An expired stored code gets a 4xx, which is not retried: the activity
  // would be lost. The adapter refreshes the code first.
  it("sends a refreshed code when the stored one has expired", async () => {
    vi.mocked(usrActivity).mockResolvedValue(undefined);
    tokens.stored = "expired";
    tokens.fresh = "fresh";
    const adapter = createWebBroadcastAdapter();

    await adapter.recordActivity!(100, "tx-1", 42);

    expect(usrActivity).toHaveBeenCalledWith("fresh", 100, undefined, "tx-1");
  });

  // #2223 review: the account that broadcast is rewarded, even when the user
  // switched to another account before the broadcast settled.
  it("records for the broadcasting account, not the active one", async () => {
    vi.mocked(usrActivity).mockResolvedValue(undefined);
    tokens.others = { bob: "bob-code" };
    const adapter = createWebBroadcastAdapter();

    await adapter.recordActivity!(100, "tx-1", 42, "bob");

    expect(usrActivity).toHaveBeenCalledWith("bob-code", 100, undefined, "tx-1");
  });

  it("fails, so the SDK reports it, when the broadcasting account logged out", async () => {
    ls.remove("active_user");
    const adapter = createWebBroadcastAdapter();

    await expect(adapter.recordActivity!(100, "tx-1", 42, "bob")).rejects.toThrow();
    expect(usrActivity).not.toHaveBeenCalled();
  });

  it("lets a failed request reach the caller, which reports it", async () => {
    const error = Object.assign(new Error("Request failed with status 503"), { status: 503 });
    vi.mocked(usrActivity).mockRejectedValue(error);
    const adapter = createWebBroadcastAdapter();

    await expect(adapter.recordActivity!(100, "tx-1")).rejects.toBe(error);
  });

  it("fails when the session has no code, instead of dropping the activity", async () => {
    tokens.stored = undefined;
    tokens.fresh = undefined;
    const adapter = createWebBroadcastAdapter();

    await expect(adapter.recordActivity!(100, "tx-1")).rejects.toThrow();
    expect(usrActivity).not.toHaveBeenCalled();
  });

  it("records nothing after logout when the broadcasting account is unknown", async () => {
    ls.remove("active_user");
    const adapter = createWebBroadcastAdapter();

    await expect(adapter.recordActivity!(100, "tx-1")).resolves.toBeUndefined();
    expect(usrActivity).not.toHaveBeenCalled();
  });

  it("reports a failed request to Sentry with the type and status", () => {
    const adapter = createWebBroadcastAdapter();
    const error = Object.assign(new Error("Request failed with status 503"), { status: 503 });

    adapter.reportActivityFailure!({
      activityType: 100,
      reason: "request-failed",
      status: 503,
      error
    });

    expect(sentry.captureMessage).toHaveBeenCalledTimes(1);
    const [message, context] = sentry.captureMessage.mock.calls[0];
    expect(message).toBe("points-activity: request-failed/100");
    expect(context).toMatchObject({
      level: "warning",
      fingerprint: ["points-activity", "request-failed"],
      tags: {
        "activity.type": "100",
        "activity.reason": "request-failed",
        "activity.status": "503"
      },
      user: { username: "alice" }
    });
    // The error's name only: a message could carry request details.
    expect(context.extra).toEqual({ error: "Error" });
  });

  it("names the broadcasting account, not the one active now", () => {
    const adapter = createWebBroadcastAdapter();

    adapter.reportActivityFailure!({
      activityType: 100,
      reason: "request-failed",
      username: "bob"
    });

    expect(sentry.captureMessage.mock.calls[0][1].user).toEqual({ username: "bob" });
  });

  it("reports a missing transaction id with the result key names only", () => {
    const adapter = createWebBroadcastAdapter();

    adapter.reportActivityFailure!({
      activityType: 130,
      reason: "missing-tx-id",
      resultKeys: ["result", "success"]
    });

    const [message, context] = sentry.captureMessage.mock.calls[0];
    expect(message).toBe("points-activity: missing-tx-id/130");
    expect(context.tags["activity.status"]).toBe("none");
    expect(context.extra).toEqual({ resultKeys: ["result", "success"] });
  });

  it("never throws when Sentry throws", () => {
    sentry.captureMessage.mockImplementation(() => {
      throw new Error("sentry down");
    });
    const adapter = createWebBroadcastAdapter();

    expect(() =>
      adapter.reportActivityFailure!({ activityType: 100, reason: "missing-tx-id", resultKeys: [] })
    ).not.toThrow();
  });
});
