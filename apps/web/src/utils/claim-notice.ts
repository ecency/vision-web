const HOLD_MS = 10_000;
const HIDDEN_TAB_DELAY_MS = 300;

/**
 * Every open tab receives the same notice, and one is enough: true in the tab that is to show it.
 * The tabs behind wait a moment, so the one somebody looks at comes first.
 */
export async function claimNotice(id: string | undefined): Promise<boolean> {
  if (!id || typeof navigator === "undefined" || !navigator.locks) {
    return true;
  }
  if (document.hidden) {
    await new Promise((resolve) => setTimeout(resolve, HIDDEN_TAB_DELAY_MS));
  }
  return new Promise((resolve) => {
    navigator.locks
      .request(`ecency-notice-${id}`, { ifAvailable: true }, (lock) => {
        resolve(!!lock);
        return lock ? new Promise((release) => setTimeout(release, HOLD_MS)) : undefined;
      })
      .catch(() => resolve(true));
  });
}
