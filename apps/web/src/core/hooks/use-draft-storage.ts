import { useCallback, useState } from "react";
import useLocalStorage from "react-use/lib/useLocalStorage";

/**
 * A field of a composer that waits in the browser until it is sent. Without `persist` (an edit, a
 * draft of the server) the value lives as long as the form and leaves the stored one alone.
 * `persist` must not change while mounted.
 */
export function useDraftStorage<T>(persist: boolean, key: string, initialValue: T) {
  // Storage keeps the initial value under a free key: not that of an edit.
  const stored = useLocalStorage<T>(key, persist ? initialValue : undefined);
  const [value, setValue] = useState<T>(initialValue);
  const set = useCallback((next: T) => setValue(() => next), []);
  const clear = () => setValue(() => initialValue);

  return persist
    ? ([stored[0], stored[1] as (next: T) => void, stored[2]] as const)
    : ([value, set, clear] as const);
}
