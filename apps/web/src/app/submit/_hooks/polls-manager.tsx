import React, { createContext, PropsWithChildren, useCallback, useState } from "react";
import { PollSnapshot } from "@/features/polls";
import useLocalStorage from "react-use/lib/useLocalStorage";
import { NEW_POST_KEYS } from "./new-post-storage";

export const PollsContext = createContext<{
  activePoll?: PollSnapshot;
  setActivePoll: (v: PollSnapshot | undefined) => void;
  clearActivePoll: () => void;
}>({
  activePoll: undefined,
  setActivePoll: () => {},
  clearActivePoll: () => {}
});

interface PollsManagerProps {
  /** Whether this is the new post, whose poll is stored between visits (see useNewPostStorage). */
  persist?: boolean;
}

export function PollsManager({ persist = true, children }: PropsWithChildren<PollsManagerProps>) {
  const [storedPoll, setStoredPoll, clearStoredPoll] = useLocalStorage<PollSnapshot | undefined>(
    NEW_POST_KEYS.poll,
    undefined,
    {
      raw: false,
      deserializer: (value) => {
        if (value) {
          const parsedInstance = JSON.parse(value) as PollSnapshot;
          parsedInstance.endTime = new Date(parsedInstance.endTime);
          return parsedInstance;
        }
        return undefined;
      },
      serializer: (value) => (value ? JSON.stringify(value) : "")
    }
  );

  const [ownPoll, setOwnPoll] = useState<PollSnapshot>();
  // A draft comes from the server with its end time as text.
  const applyOwnPoll = useCallback(
    (poll: PollSnapshot | undefined) =>
      setOwnPoll(poll ? { ...poll, endTime: new Date(poll.endTime) } : undefined),
    []
  );
  const clearOwnPoll = useCallback(() => setOwnPoll(undefined), []);

  const value = persist
    ? {
        activePoll: storedPoll,
        setActivePoll: setStoredPoll,
        clearActivePoll: clearStoredPoll
      }
    : { activePoll: ownPoll, setActivePoll: applyOwnPoll, clearActivePoll: clearOwnPoll };

  return (
    <PollsContext.Provider value={value}>
      {children}
    </PollsContext.Provider>
  );
}
