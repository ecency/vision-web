"use client";

import React, { createContext, PropsWithChildren, useMemo } from "react";
import { useDraftStorage } from "@/core/hooks/use-draft-storage";
import { PollSnapshot } from "../components";
import type { PollForm } from "./use-polls-creation-management";

export const PollsContext = createContext<{
  activePoll?: PollSnapshot;
  setActivePoll: (v: PollSnapshot | undefined) => void;
  clearActivePoll: () => void;
  /** What is typed into the poll dialog, attached or not. */
  form?: PollForm;
  setForm: (form: PollForm) => void;
  clearForm: () => void;
}>({
  activePoll: undefined,
  setActivePoll: () => {},
  clearActivePoll: () => {},
  setForm: () => {},
  clearForm: () => {}
});

interface Props {
  /** The poll belongs to a draft, so every composer stores it under a key of its own. */
  storageKey: string;
  persist?: boolean;
}

export function PollsManager({ storageKey, persist = true, children }: PropsWithChildren<Props>) {
  const [poll, setActivePoll, clearActivePoll] = useDraftStorage<PollSnapshot | undefined>(
    persist,
    storageKey,
    undefined
  );
  const [form, setForm, clearForm] = useDraftStorage<PollForm | undefined>(
    persist,
    `${storageKey}_form`,
    undefined
  );
  // The storage and the server keep the end time as text.
  const activePoll = useMemo(() => poll && { ...poll, endTime: new Date(poll.endTime) }, [poll]);

  return (
    <PollsContext.Provider
      value={{ activePoll, setActivePoll, clearActivePoll, form, setForm, clearForm }}
    >
      {children}
    </PollsContext.Provider>
  );
}
