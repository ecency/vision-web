"use client";

import { useEffect, useState } from "react";
import { Entry } from "@/entities";
import { useGetPollDetailsQuery } from "./get-poll-details-query";

const ASK_EVERY = 5000;
const ASK_FOR = 2 * 60 * 1000;

/**
 * The details of a poll. The service hears of a new one a moment after its post, so one that is
 * open for votes is asked for again until it is known, for a while. `askAgain` starts that anew.
 */
export function useAwaitedPollDetails(entry: Entry | undefined, isOpen: boolean) {
  const [isAsking, setIsAsking] = useState(true);
  const pollDetails = useGetPollDetailsQuery(entry, {
    // Asking again is the retry.
    ...(isOpen && { retry: false }),
    refetchInterval: ({ state }) =>
      isOpen && isAsking && !state.data?.poll_trx_id ? ASK_EVERY : false
  });
  const isUnknown = isOpen && !!entry && !pollDetails.data?.poll_trx_id;

  useEffect(() => {
    if (!isUnknown || !isAsking) {
      return;
    }
    const timer = setTimeout(() => setIsAsking(false), ASK_FOR);
    return () => clearTimeout(timer);
  }, [isUnknown, isAsking]);

  const askAgain = () => {
    setIsAsking(true);
    void pollDetails.refetch();
  };

  return { pollDetails, isUnknown: isUnknown && pollDetails.isFetched, isAsking, askAgain };
}
