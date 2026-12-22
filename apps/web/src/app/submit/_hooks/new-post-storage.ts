import { useCallback, useState } from "react";
import useLocalStorage from "react-use/lib/useLocalStorage";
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
  poll: PREFIX + "_sa_pll"
};

/**
 * A setting of the post in the classic editor. It is stored for the new post only: a
 * draft or an edited post carries its own, which live as long as the page and leave
 * the stored ones alone. `persist` must not change while mounted.
 */
export function useNewPostStorage<T>(persist: boolean, key: string, initialValue: T) {
  const stored = useLocalStorage<T>(key, initialValue);
  const [value, setValue] = useState<T>(initialValue);
  const set = useCallback((next: T) => setValue(() => next), []);
  const clear = () => setValue(() => initialValue);

  return persist
    ? ([stored[0], stored[1] as (next: T) => void, stored[2]] as const)
    : ([value, set, clear] as const);
}

/** The new post became a draft: it goes on there, and the next new post starts empty. */
export function forgetStoredNewPost() {
  try {
    Object.values(NEW_POST_KEYS).forEach((key) => localStorage.removeItem(key));
  } catch {
    // Storage is not available, so nothing was stored either.
  }
}
