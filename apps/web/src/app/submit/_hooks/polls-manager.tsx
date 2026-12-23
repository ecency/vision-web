import React, { PropsWithChildren } from "react";
import { PollsManager as SharedPollsManager } from "@/features/polls/hooks/polls-manager";
import { NEW_POST_KEYS } from "./new-post-storage";

export { PollsContext } from "@/features/polls/hooks/polls-manager";

interface PollsManagerProps {
  /** Whether this is the new post, whose poll is stored between visits (see useDraftStorage). */
  persist?: boolean;
}

export function PollsManager({ persist, children }: PropsWithChildren<PollsManagerProps>) {
  return (
    <SharedPollsManager storageKey={NEW_POST_KEYS.poll} persist={persist}>
      {children}
    </SharedPollsManager>
  );
}
