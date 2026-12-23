const HOLD_MS = 10_000;
const UNUSED_WINDOW_DELAY_MS = 300;
const HIDDEN_TAB_DELAY_MS = 600;

/**
 * Every open tab receives the same notice, and one is enough: true in the tab that is to show it.
 * The one in use comes first, then a window beside it, then the tabs behind.
 */
export async function claimNotice(id: string | undefined): Promise<boolean> {
  if (!id || typeof navigator === "undefined" || !navigator.locks) {
    return true;
  }
  if (document.hidden || !document.hasFocus()) {
    const delay = document.hidden ? HIDDEN_TAB_DELAY_MS : UNUSED_WINDOW_DELAY_MS;
    await new Promise((resolve) => setTimeout(resolve, delay));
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
