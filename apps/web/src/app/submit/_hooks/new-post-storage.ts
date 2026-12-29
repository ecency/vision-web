import { PREFIX } from "@/utils/local-storage";

/** Where the unsaved new post and its settings are kept between visits to /submit. */
export const NEW_POST_KEYS = {
  localDraft: PREFIX + "_local_draft",
  reward: PREFIX + "_sa_r",
  beneficiaries: PREFIX + "_sa_b",
  description: PREFIX + "_sa_d",
  schedule: PREFIX + "_sa_s",
  reblog: PREFIX + "_sa_rb",
  supportEcencySettled: PREFIX + "_sa_seb",
  poll: PREFIX + "_sa_pll",
  /** What is typed into its dialog: PollsManager adds the ending. */
  pollForm: PREFIX + "_sa_pll_form"
};

/**
 * Puts a post with its settings there. Of an earlier one nothing is left, or it would apply to
 * this. False when the browser does not store it: the earlier one is there as before then.
 */
export function storeNewPost(
  values: Partial<Record<keyof typeof NEW_POST_KEYS, unknown>>
): boolean {
  const before = new Map<string, string>();
  try {
    for (const key of Object.values(NEW_POST_KEYS)) {
      const value = localStorage.getItem(key);
      if (value !== null) before.set(key, value);
    }
    forgetStoredNewPost();
    for (const [name, value] of Object.entries(values)) {
      if (value !== undefined) {
        localStorage.setItem(
          NEW_POST_KEYS[name as keyof typeof NEW_POST_KEYS],
          JSON.stringify(value)
        );
      }
    }
    return true;
  } catch {
    // Storage is not available or full. What was there has room again without the new post.
    forgetStoredNewPost();
    try {
      before.forEach((value, key) => localStorage.setItem(key, value));
    } catch {}
    return false;
  }
}

/** The new post became a draft: it goes on there, and the next new post starts empty. */
export function forgetStoredNewPost() {
  try {
    Object.values(NEW_POST_KEYS).forEach((key) => localStorage.removeItem(key));
  } catch {
    // Storage is not available, so nothing was stored either.
  }
}
