import { useRef } from "react";
import useInterval from "react-use/lib/useInterval";
import { getPost } from "@ecency/sdk";
import { Entry } from "@/entities";
import { isLocalEntry } from "./is-local-entry";

/**
 * Asks for a wave the reader has just posted until it is on the chain. Not through the query of the
 * entry: the reader's own copy waits there and would answer.
 */
export function useEntryChecking(entry: Entry | undefined, onConfirmed: (entry: Entry) => void) {
  const isAsking = useRef(false);

  useInterval(
    async () => {
      if (!entry || isAsking.current) {
        return;
      }

      isAsking.current = true;
      try {
        const confirmed = await getPost(entry.author, entry.permlink);
        if (confirmed) {
          onConfirmed(confirmed);
        }
      } catch (e) {
        // Asked again at the next interval.
      } finally {
        isAsking.current = false;
      }
    },
    entry && isLocalEntry(entry) ? 3000 : null
  );
}
