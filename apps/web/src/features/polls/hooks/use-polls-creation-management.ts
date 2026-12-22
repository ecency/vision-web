"use client";

import useLocalStorage from "react-use/lib/useLocalStorage";
import { useEffect, useMemo, useState } from "react";
import dayjs from "@/utils/dayjs";
import { PollSnapshot } from "../components";
import { PREFIX } from "@/utils/local-storage";

export function usePollsCreationManagement(poll?: PollSnapshot) {
  const [title, setTitle] = useLocalStorage(PREFIX + "_plls_t", "");
  const [endTime, setEndTime] = useLocalStorage(PREFIX + "_plls_et", "23:59");
  const [endDate, setEndDate] = useLocalStorage(
    PREFIX + "_plls_ed",
    dayjs().add(7, "day").toDate(),
    {
      raw: false,
      deserializer: (v: string) => {
        const date = new Date(v);
        // If the stored day is over, reset to 7 days from now
        if (dayjs(date).isBefore(dayjs(), "day")) {
          return dayjs().add(7, "day").toDate();
        }
        return date;
      },
      serializer: (v: Date) => v.toISOString()
    }
  );
  const [accountAge, setAccountAge] = useLocalStorage(PREFIX + "_plls_ag", 100);
  const [choices, setChoices] = useLocalStorage<string[]>(PREFIX + "_plls_ch", [
    "",
    ""
  ]);
  const [interpretation, setInterpretation] =
    useState<PollSnapshot["interpretation"]>("number_of_votes");
  const [voteChange, setVoteChange] = useLocalStorage(PREFIX + "_plls_vc", true);
  const [hideVotes, setHideVotes] = useLocalStorage(PREFIX + "_plls_cs", false);
  const [storedMaxChoices, setMaxChoicesVoted] = useLocalStorage(PREFIX + "_plls_mcv", 1);
  // Choices may have been removed since, or belong to another poll.
  const maxChoicesVoted = Math.min(storedMaxChoices ?? 1, choices?.length || 1);

  const hasEmptyOrDuplicatedChoices = useMemo(() => {
    if (!choices || choices.length <= 1) {
      return true;
    }

    const hasDuplicates = new Set(choices).size !== choices.length;
    return choices.some((c) => !c) || hasDuplicates;
  }, [choices]);
  const endsAt = useMemo(() => {
    const [hours, mins] = (endTime ?? "").split(":");
    return dayjs(endDate).hour(+hours).minute(+mins).toDate();
  }, [endDate, endTime]);
  const isExpiredEndDate = dayjs(endsAt).isBefore(dayjs());

  useEffect(() => {
    if (poll) {
      setTitle(poll.title);
      setChoices(poll.choices);
      setAccountAge(poll.filters.accountAge);
      setEndDate(poll.endTime);
      setEndTime(dayjs(poll.endTime).format("HH:mm"));
      setMaxChoicesVoted(poll.maxChoicesVoted);
      setInterpretation(poll.interpretation);
      setVoteChange(poll.voteChange);
      setHideVotes(poll.hideVotes);
    }
  }, [
    poll,
    setAccountAge,
    setChoices,
    setEndDate,
    setEndTime,
    setHideVotes,
    setMaxChoicesVoted,
    setTitle,
    setVoteChange
  ]);

  const pushChoice = (choice: string) => setChoices([...(choices ?? []), choice]);

  const deleteChoiceByIndex = (index: number) => {
    const next = [...(choices ?? [])];
    next.splice(index, 1);
    return setChoices(next);
  };

  const updateChoiceByIndex = (choice: string, index: number) => {
    const next = [...(choices ?? [])];
    next.splice(index, 1, choice);
    return setChoices(next);
  };

  return {
    title,
    setTitle,
    choices,
    pushChoice,
    deleteChoiceByIndex,
    updateChoiceByIndex,
    hasEmptyOrDuplicatedChoices,
    accountAge,
    setAccountAge,
    endDate,
    setEndDate,
    interpretation,
    setInterpretation,
    hideVotes,
    setHideVotes,
    voteChange,
    setVoteChange,
    endsAt,
    isExpiredEndDate,
    endTime,
    setEndTime,
    maxChoicesVoted,
    setMaxChoicesVoted,
    clearAll: () => {
      setTitle("");
      setEndDate(dayjs().add(7, "day").toDate()); // Reset to 7 days from now
      setAccountAge(100);
      setChoices(["", ""]); // Reset to 2 empty choices instead of clearing
      setEndTime("23:59"); // Default to end of day
      setMaxChoicesVoted(1);
      setInterpretation("number_of_votes");
      setVoteChange(true);
      setHideVotes(false);
    }
  };
}
