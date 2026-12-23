"use client";

import { useContext, useEffect } from "react";
import dayjs from "@/utils/dayjs";
import { PollSnapshot } from "../components";
import { PollsContext } from "./polls-manager";

const emptyForm = () => ({
  title: "",
  endTime: "23:59",
  endDate: dayjs().add(7, "day").toDate(),
  accountAge: 100,
  choices: ["", ""],
  interpretation: "number_of_votes" as PollSnapshot["interpretation"],
  voteChange: true,
  hideVotes: false,
  maxChoicesVoted: 1
});

export type PollForm = ReturnType<typeof emptyForm>;

/** The fields of the poll dialog. They wait with the draft of the composer it belongs to. */
export function usePollsCreationManagement(poll?: PollSnapshot) {
  const { form: draft, setForm, clearForm } = useContext(PollsContext);
  const form = { ...emptyForm(), ...draft };
  // Text when it comes from the storage. A day that is over starts anew.
  form.endDate = dayjs(form.endDate).isBefore(dayjs(), "day")
    ? emptyForm().endDate
    : new Date(form.endDate);
  const { choices } = form;
  // Choices may have been removed since.
  form.maxChoicesVoted = Math.min(form.maxChoicesVoted, choices.length || 1);
  const [hours, minutes] = form.endTime.split(":");
  const endsAt = dayjs(form.endDate).hour(+hours).minute(+minutes).toDate();
  const change = (fields: Partial<PollForm>) => setForm({ ...form, ...fields });

  useEffect(() => {
    if (poll) {
      setForm({
        title: poll.title,
        choices: poll.choices,
        accountAge: poll.filters.accountAge,
        endDate: poll.endTime,
        endTime: dayjs(poll.endTime).format("HH:mm"),
        interpretation: poll.interpretation,
        voteChange: poll.voteChange,
        hideVotes: poll.hideVotes,
        maxChoicesVoted: poll.maxChoicesVoted || 1
      });
    }
  }, [poll]);

  return {
    ...form,
    setTitle: (title: string) => change({ title }),
    pushChoice: (choice: string) => change({ choices: [...choices, choice] }),
    deleteChoiceByIndex: (index: number) =>
      change({ choices: choices.filter((_, i) => i !== index) }),
    updateChoiceByIndex: (choice: string, index: number) =>
      change({ choices: choices.map((c, i) => (i === index ? choice : c)) }),
    hasEmptyOrDuplicatedChoices:
      choices.length <= 1 || choices.some((c) => !c) || new Set(choices).size !== choices.length,
    setAccountAge: (accountAge: number) => change({ accountAge }),
    setEndDate: (endDate: Date) => change({ endDate }),
    setInterpretation: (interpretation: PollForm["interpretation"]) => change({ interpretation }),
    setHideVotes: (hideVotes: boolean) => change({ hideVotes }),
    setVoteChange: (voteChange: boolean) => change({ voteChange }),
    setEndTime: (endTime: string) => change({ endTime }),
    setMaxChoicesVoted: (maxChoicesVoted: number) => change({ maxChoicesVoted }),
    endsAt,
    isExpiredEndDate: dayjs(endsAt).isBefore(dayjs()),
    clearAll: clearForm
  };
}
