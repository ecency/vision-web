import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usrActivity, USR_ACTIVITY_RETRY_DELAYS_MS } from "./requests";

const jsonResponse = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("usrActivity retries (#2223)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // Runs usrActivity to completion through every backoff wait.
  const run = async (promise: Promise<void>) => {
    const settled = promise.then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    await vi.runAllTimersAsync();
    return settled;
  };

  it("retries a network error and succeeds on a later attempt", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse(201));

    const result = await run(usrActivity("code", 100, "", "tx-1"));

    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries a 5xx and succeeds on a later attempt", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(503))
      .mockResolvedValueOnce(jsonResponse(502))
      .mockResolvedValueOnce(jsonResponse(201));

    const result = await run(usrActivity("code", 100, "", "tx-1"));

    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("retries a 429", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(429))
      .mockResolvedValueOnce(jsonResponse(201));

    const result = await run(usrActivity("code", 130, "", "tx-2"));

    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([400, 401, 403])(
    "does not retry a %i and throws after one request",
    async (status) => {
      fetchMock.mockResolvedValue(jsonResponse(status));

      const result = await run(usrActivity("code", 100, "", "tx-1"));

      expect(result.ok).toBe(false);
      expect((result as { error: { status?: number } }).error.status).toBe(
        status,
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  // A check-in (10) or login (20) carries no transaction id, so the backend
  // cannot tell a retry from a new activity: a retried login could be paid twice.
  it.each([10, 20])(
    "does not retry activity type %i, which has no transaction id",
    async (ty) => {
      fetchMock.mockResolvedValue(jsonResponse(503));

      const result = await run(usrActivity("code", ty));

      expect(result.ok).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it("gives up after the last attempt and throws with the status", async () => {
    fetchMock.mockResolvedValue(jsonResponse(503));

    const result = await run(usrActivity("code", 100, "", "tx-1"));

    expect(result.ok).toBe(false);
    expect((result as { error: { status?: number } }).error.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(
      USR_ACTIVITY_RETRY_DELAYS_MS.length + 1,
    );
  });

  it("sends the same body on every attempt", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(500))
      .mockResolvedValueOnce(jsonResponse(201));

    await run(usrActivity("code", 100, 7, "tx-1"));

    const bodies = fetchMock.mock.calls.map(([, init]) =>
      JSON.parse(init.body),
    );
    expect(bodies).toEqual([
      { code: "code", ty: 100, bl: 7, tx: "tx-1" },
      { code: "code", ty: 100, bl: 7, tx: "tx-1" },
    ]);
  });

  it("waits before each retry instead of retrying at once", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(503))
      .mockResolvedValueOnce(jsonResponse(201));

    const promise = usrActivity("code", 100, "", "tx-1");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(USR_ACTIVITY_RETRY_DELAYS_MS[0] - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
