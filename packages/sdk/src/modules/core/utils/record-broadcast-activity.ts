import type {
  ActivityFailure,
  PlatformAdapter,
} from "../types/platform-adapter";

function report(adapter: PlatformAdapter, failure: ActivityFailure): void {
  try {
    adapter.reportActivityFailure?.(failure);
  } catch {
    // Telemetry must never break the broadcast flow.
  }
}

/**
 * Records the points activity of a broadcast (post, comment, vote, reblog), fire
 * and forget. Never throws and never blocks the caller.
 *
 * Both ways an activity can be lost are reported through
 * `adapter.reportActivityFailure`: a result without a transaction id (nothing can
 * be sent), and a request that failed after `usrActivity`'s retries.
 *
 * Async broadcasts return `{ tx_id, status }` instead of a confirmation with
 * `id`, so `tx_id` is the fallback.
 */
export function recordBroadcastActivity(
  adapter: PlatformAdapter | undefined,
  activityType: number,
  result: unknown,
): void {
  if (!adapter?.recordActivity) {
    return;
  }

  const r = (result ?? {}) as {
    id?: string;
    tx_id?: string;
    block_num?: number;
  };
  const txId = r.id ?? r.tx_id;

  if (!txId) {
    report(adapter, {
      activityType,
      reason: "missing-tx-id",
      resultKeys:
        typeof result === "object" && result !== null
          ? Object.keys(result)
          : [],
    });
    return;
  }

  const onError = (error: unknown) => {
    const status = (error as { status?: unknown } | undefined)?.status;
    report(adapter, {
      activityType,
      reason: "request-failed",
      ...(typeof status === "number" ? { status } : {}),
      error,
    });
  };

  try {
    adapter.recordActivity(activityType, txId, r.block_num).catch(onError);
  } catch (error) {
    onError(error);
  }
}
