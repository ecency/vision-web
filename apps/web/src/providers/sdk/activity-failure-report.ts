import type { ActivityFailure } from "@ecency/sdk";
import { sentry } from "@/core/sentry/lazy-sentry";

/**
 * A points activity that never reached the points backend (#2223): one Sentry
 * warning per loss, grouped by reason, so a lost post or vote reward leaves a
 * record instead of a console line. Carries the activity type, the HTTP status
 * of the last attempt and, for a result without a transaction id, the result's
 * key names only. Never throws.
 */
export function reportActivityFailure(failure: ActivityFailure, username: string | undefined) {
  try {
    const { activityType, reason, status, resultKeys, error } = failure;
    const extra: Record<string, unknown> = {};
    if (resultKeys) {
      extra.resultKeys = resultKeys;
    }
    if (error !== undefined) {
      extra.error = error instanceof Error ? error.message : String(error);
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
