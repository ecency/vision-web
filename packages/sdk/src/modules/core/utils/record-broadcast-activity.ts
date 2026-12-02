import type {
  ActivityFailure,
  PlatformAdapter,
} from "../types/platform-adapter";

function report(adapter: PlatformAdapter, failure: ActivityFailure): void {
  try {
    // Typed as returning void, but an async hook still returns a promise: its
    // rejection must not surface after the broadcast succeeded.
    const returned: unknown = adapter.reportActivityFailure?.(failure);
    if (
      returned &&
      typeof (returned as PromiseLike<unknown>).then === "function"
    ) {
      Promise.resolve(returned).catch(() => {});
    }
  } catch {
    // Telemetry must never break the broadcast flow.
  }
}

// Fields a broadcast result of any auth method may carry.
const KNOWN_RESULT_KEYS = new Set([
  "id",
  "tx_id",
  "trx_id",
  "block_num",
  "trx_num",
  "expired",
  "status",
  "success",
  "result",
  "error",
  "message",
  "data",
  "uuid",
  "cmd",
]);

/**
 * The result's key names, for the log. Only known fields are named; any other
 * key is counted, so a key that is itself data (a token, an address) never
 * leaves the device.
 */
function resultKeyNames(result: unknown): string[] {
  if (typeof result !== "object" || result === null) {
    return [];
  }
  const keys = Object.keys(result);
  const known = keys.filter((key) => KNOWN_RESULT_KEYS.has(key));
  const others = keys.length - known.length;
  return others > 0 ? [...known, `+${others} other`] : known;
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
 *
 * `username` is the account that broadcast: the platform records the activity
 * for it, not for whichever account is active once the broadcast settles.
 */
export function recordBroadcastActivity(
  adapter: PlatformAdapter | undefined,
  activityType: number,
  result: unknown,
  username?: string,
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

  const account = username ? { username } : {};

  if (!txId) {
    report(adapter, {
      activityType,
      reason: "missing-tx-id",
      resultKeys: resultKeyNames(result),
      ...account,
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
      ...account,
    });
  };

  try {
    adapter
      .recordActivity(activityType, txId, r.block_num, username)
      .catch(onError);
  } catch (error) {
    onError(error);
  }
}
