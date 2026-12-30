"use client";

import { useActiveAccount } from "@/core/hooks/use-active-account";

import React, { useEffect, useMemo, useState } from "react";
import { PollSnapshot } from "./polls-creation";
import { Button } from "@ui/button";
import { useSignPollVoteByKey } from "../api";
import { useAwaitedPollDetails } from "../api/use-awaited-poll-details";
import { PollOption } from "./poll-option";
import { PollOptionWithResults } from "./poll-option-with-results";
import { PollVotesListDialog } from "./poll-votes-list-dialog";
import { UilClock, UilPanelAdd } from "@tooni/iconscout-unicons-react";
import dayjs from "@/utils/dayjs";
import useLocalStorage from "react-use/lib/useLocalStorage";
import { FormControl } from "@ui/input";
import { useSet } from "react-use";
import { Entry } from "@/entities";
import { PREFIX } from "@/utils/local-storage";
import { classNameObject } from "@ui/util";
import i18next from "i18next";

interface Props {
  poll: PollSnapshot;
  isReadOnly: boolean;
  entry?: Entry;
  compact?: boolean;
}

export function PollWidget({ poll, isReadOnly, entry, compact = false }: Props) {
  const { activeUser } = useActiveAccount();

  const isFinished = useMemo(() => dayjs(poll.endTime).isBefore(dayjs()), [poll.endTime]);
  const { pollDetails, isUnknown, isAsking, askAgain } = useAwaitedPollDetails(
    entry,
    !isReadOnly && !isFinished
  );
  const activeUserVote = useMemo(
    () => (pollDetails.data?.poll_voters ?? []).find((pv) => pv.name === activeUser?.username),
    [pollDetails.data?.poll_voters, activeUser?.username]
  );

  const { mutate: vote, isPending: isVoting } = useSignPollVoteByKey(pollDetails.data);

  const [activeChoices, { add: addActiveChoice, remove: removeActiveChoice, clear: clearChoices }] = useSet<string>();
  const [resultsMode, setResultsMode] = useState(false);
  const [isVotedAlready, setIsVotedAlready] = useState(false);
  const [showEndDate, setShowEndDate] = useLocalStorage(PREFIX + "_plls_set", false);
  const [interpretation, setInterpretation] =
    useState<PollSnapshot["interpretation"]>("number_of_votes");

  const endTimeFullDate = useMemo(
    () =>
      dayjs(poll.endTime).isValid()
        ? dayjs(poll.endTime).format("DD.MM.YYYY HH:mm")
        : "Unset",
    [poll.endTime]
  );
  const isAuthor = !!activeUser && activeUser.username === entry?.author;
  const canSeeResults =
    !(poll.hideResults ?? poll.hideVotes) || isAuthor || isFinished || !!activeUserVote;
  const showResults = resultsMode && canSeeResults;
  const showVoters =
    !!entry && !!pollDetails.data && showResults && (!poll.hideVotes || isAuthor);
  const hasNoResult = isFinished && pollDetails.isError && !pollDetails.data;
  const showChangeVote = useMemo(
    () =>
      (poll.voteChange || !activeUserVote) && showResults && pollDetails.data?.status === "Active",
    [showResults, poll.voteChange, pollDetails.data?.status, activeUserVote]
  );
  const showVote = useMemo(
    () => pollDetails.data?.status === "Active" && !showResults && pollDetails.data?.poll_trx_id,
    [pollDetails.data?.status, showResults, pollDetails.data?.poll_trx_id]
  );
  const isInterpretationSelectionDisabled = useMemo(
    () => pollDetails.data?.poll_stats?.total_hive_hp_incl_proxied === null,
    [pollDetails.data?.poll_stats?.total_hive_hp_incl_proxied]
  );

  // What one account has chosen is not the next one's choice. A visitor's goes on after the login.
  useEffect(
    () => (activeUser?.username ? () => clearChoices() : undefined),
    [activeUser?.username, clearChoices]
  );

  useEffect(() => {
    if (activeUserVote) {
      for (const choiceNum of activeUserVote.choices) {
        const choice = pollDetails.data?.poll_choices.find(
          (pc) => pc.choice_num === choiceNum
        );
        if (choice) {
          addActiveChoice(choice.choice_text);
        }
      }
    }
  }, [activeUserVote, addActiveChoice, pollDetails.data]);

  useEffect(() => {
    setResultsMode(isVotedAlready || isFinished);
  }, [isVotedAlready, isFinished]);

  useEffect(() => {
    setIsVotedAlready(!!activeUserVote);
  }, [activeUserVote]);

  useEffect(() => {
    if (isInterpretationSelectionDisabled) {
      setInterpretation("number_of_votes");
    } else {
      setInterpretation(
        (pollDetails.data?.preferred_interpretation ??
          "number_of_votes") as PollSnapshot["interpretation"]
      );
    }
  }, [pollDetails.data, isInterpretationSelectionDisabled]);

  return (
    <div className="grid grid-cols-1 gap-4 border border-[--border-color] rounded-3xl p-4 dark:border-gray-900">
      <div>
        {isReadOnly && (
          <div className="text-xs uppercase tracking-wide font-semibold opacity-50">
            {i18next.t("polls.preview-mode")}
          </div>
        )}
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="font-semibold text-lg">{poll.title}</div>
          <div className="text-sm flex items-center gap-3 text-gray-600 py-1 min-h-[3rem] dark:text-gray-400 whitespace-nowrap">
            {showEndDate && (
              <>
                <div className="flex flex-col">
                  <span>
                    {isFinished ? i18next.t("polls.finished") : i18next.t("polls.end-time")}
                  </span>
                  <span className="text-blue-dark-sky font-semibold">{endTimeFullDate}</span>
                </div>
              </>
            )}
            <Button
              noPadding={true}
              icon={<UilClock />}
              onClick={() => setShowEndDate(!showEndDate)}
              appearance="gray-link"
              aria-label={i18next.t("polls.toggle-end-time", {
                defaultValue: "Toggle end time"
              })}
              aria-pressed={showEndDate}
            />
          </div>
        </div>
        {poll.filters.accountAge > 0 && (
          <div className="text-sm text-gray-600 dark:text-gray-400">
            {i18next.t("polls.account-age-hint", { n: poll.filters.accountAge })}
          </div>
        )}
        {!showResults && (
          <div className="text-sm text-gray-600 dark:text-gray-400">
            {i18next.t("polls.max-votes-hint", { n: poll.maxChoicesVoted || 1 })}
          </div>
        )}
      </div>
      <div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {(poll.choices ?? []).map((choice) =>
            showResults ? (
              <PollOptionWithResults
                interpretation={interpretation}
                key={choice}
                entry={entry}
                choice={choice}
                activeChoices={activeChoices}
              />
            ) : (
              <PollOption
                choice={choice}
                key={choice}
                addActiveChoice={(v) => {
                  if (activeChoices.size < (pollDetails.data?.max_choices_voted || 1)) {
                    addActiveChoice(v);
                  }
                }}
                removeActiveChoice={removeActiveChoice}
                activeChoices={activeChoices}
              />
            )
          )}
          {showResults &&
            isAuthor &&
            !isInterpretationSelectionDisabled && (
              <div className="flex items-center gap-2 flex-wrap">
                <div>{i18next.t("polls.interpretation")}</div>
                <FormControl
                  full={false}
                  type="select"
                  size="xs"
                  value={interpretation}
                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                    setInterpretation(e.target.value as PollSnapshot["interpretation"])
                  }
                >
                  <option value="number_of_votes">{i18next.t("polls.number_of_votes")}</option>
                  <option value="tokens">{i18next.t("polls.tokens")}</option>
                </FormControl>
              </div>
            )}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 items-center mt-4">
          {showVote && (
            <Button
              disabled={isReadOnly || !activeUser || activeChoices.size === 0 || isVoting}
              icon={<UilPanelAdd />}
              iconPlacement="left"
              size="lg"
              className="font-semibold text-sm px-4"
              onClick={() => {
                setIsVotedAlready(false);
                vote({ choices: activeChoices!! });
              }}
            >
              {i18next.t(isVoting ? "polls.voting" : "polls.vote")}
            </Button>
          )}
          {hasNoResult && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
              <span>{i18next.t("polls.no-result")}</span>
              <Button
                appearance="link"
                size="sm"
                isLoading={pollDetails.isFetching}
                onClick={askAgain}
              >
                {i18next.t("g.try-again")}
              </Button>
            </div>
          )}
          {isUnknown &&
            (pollDetails.data && isAsking ? (
              <Button size="sm" disabled={true}>
                {i18next.t("polls.creating-in-progress")}
              </Button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                <span>{i18next.t("polls.not-ready")}</span>
                <Button
                  appearance="link"
                  size="sm"
                  isLoading={pollDetails.isFetching}
                  onClick={askAgain}
                >
                  {i18next.t("g.try-again")}
                </Button>
              </div>
            ))}
          {showChangeVote && (
            <Button appearance="link" size="sm" onClick={() => setResultsMode(false)}>
              {i18next.t("polls.back-to-vote")}
            </Button>
          )}
          {!showResults && canSeeResults && (
            <Button appearance="link" size="sm" onClick={() => setResultsMode(true)}>
              {i18next.t("polls.view-votes")}
            </Button>
          )}
          {showVoters && <PollVotesListDialog entry={entry} />}
        </div>
      </div>
    </div>
  );
}
