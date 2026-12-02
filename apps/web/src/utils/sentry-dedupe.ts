import type { Event, Integration } from "@sentry/core";

/**
 * Grouping fingerprints of telemetry that counts each occurrence: RC shortfall
 * (api/rc-shortfall-report) and lost points activities
 * (providers/sdk/activity-failure-report).
 */
const TELEMETRY_FINGERPRINTS = new Set(["rc-shortfall", "points-activity"]);

function isTelemetryEvent(event: Event): boolean {
  const first = event.fingerprint?.[0];
  return first !== undefined && TELEMETRY_FINGERPRINTS.has(first);
}

/**
 * Sentry's default Dedupe drops an event equal to the previous one by
 * message, fingerprint and stacktrace, ignoring user and tags. RC telemetry
 * counts each failure (the reporter already dedupes per error object and
 * per account/op/day), so a second account hitting the same failure must
 * not be dropped (#2196). The same holds for a lost points activity (#2223).
 * Telemetry events skip Dedupe and are not remembered as its previous event,
 * so ordinary errors are deduped exactly as before.
 */
function exemptTelemetry(dedupe: Integration): Integration {
  const inner = dedupe.processEvent;
  if (!inner) return dedupe;
  return {
    ...dedupe,
    processEvent(event, hint, client) {
      if (isTelemetryEvent(event)) return event;
      return inner.call(dedupe, event, hint, client);
    }
  };
}

/** The client's integrations: defaults minus BrowserTracing, Dedupe exempting telemetry. */
export function clientIntegrations(defaults: Integration[]): Integration[] {
  return defaults
    .filter((i) => i.name !== "BrowserTracing")
    .map((i) => (i.name === "Dedupe" ? exemptTelemetry(i) : i));
}
