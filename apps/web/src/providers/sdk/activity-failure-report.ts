import type { ActivityFailure } from "@ecency/sdk";
import { sentry } from "@/core/sentry/lazy-sentry";

/**
 * A points activity that never reached the points backend (#2223): a Sentry
 * warning grouped by reason, so a lost post or vote reward leaves a record
 * instead of a console line. Exempt from Sentry's Dedupe (utils/sentry-dedupe),
 * so a second account's identical loss is kept. Carries the activity type, the HTTP status
 * of the last attempt, the error's name (never its message, which a fetch wrapper
 * could fill with request details) and, for a result without a transaction id,
 * the result's key names only. Never throws.
 */
export function reportActivityFailure(failure: ActivityFailure, username: string | undefined) {
  try {
    const { activityType, reason, status, resultKeys, error } = failure;
    const extra: Record<string, unknown> = {};
    if (resultKeys) {
      extra.resultKeys = resultKeys;
    }
    if (error !== undefined) {
      extra.error = error instanceof Error ? error.name : typeof error;
    }

    sentry.captureMessage(`points-activity: ${reason}/${activityType}`, {
      level: "warning",
      fingerprint: ["points-activity", reason],
      tags: {
        "activity.type": String(activityType),
        "activity.reason": reason,
        "activity.status": status === undefined ? "none" : String(status)
      },
      extra,
      ...(username ? { user: { username } } : {})
    });
  } catch {
    // Telemetry must never break the broadcast flow.
  }
}
