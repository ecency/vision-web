import { getDiscussionsQueryOptions } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Entry, WaveEntry } from "@/entities";

/** The replies to a wave, each with its own replies in `replies`. */
export function useWaveDiscussionsList(entry: WaveEntry) {
  const { data: discussions } = useQuery(getDiscussionsQueryOptions(entry));

  return useMemo(() => {
    const repliesTo = (parent: Entry): WaveEntry[] =>
      (discussions ?? [])
        .filter(
          (item) => item.parent_author === parent.author && item.parent_permlink === parent.permlink
        )
        .map((item) => ({ ...item, host: entry.host, replies: repliesTo(item) }) as WaveEntry);

    return repliesTo(entry);
  }, [discussions, entry]);
}
