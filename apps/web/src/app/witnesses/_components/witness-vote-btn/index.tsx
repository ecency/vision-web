"use client";

import { useActiveAccount } from "@/core/hooks/use-active-account";

import React, { useMemo } from "react";
import i18next from "i18next";
import "./_index.scss";
import { error, LoginRequired } from "@/features/shared";
import { formatError } from "@/api/format-error";
import { chevronUpSvg } from "@ui/svg";
import { useWitnessVoteMutation } from "@/api/sdk-mutations";
import { Button } from "@ui/button";
import { useActiveUserWitnessVotesQuery } from "@/app/witnesses/_queries";

interface Props {
  witness: string;
}

export function WitnessVoteBtn({ witness }: Props) {
  const { activeUser } = useActiveAccount();
  // Not the votes on the page: with ?username= those are another account's.
  const { data: witnessVotes } = useActiveUserWitnessVotesQuery();

  const { mutateAsync: vote, isPending } = useWitnessVoteMutation(witness);

  const voted = useMemo(() => witnessVotes?.includes(witness) === true, [witness, witnessVotes]);

  const toggle = async () => {
    try {
      await vote({ approve: !voted });
    } catch (e) {
      error(...formatError(e));
    }
  };

  const btn = (
    <Button
      size="sm"
      noPadding={true}
      className="w-8"
      icon={chevronUpSvg}
      appearance={voted ? "pressed" : "primary"}
      outline={!voted}
      disabled={witness === ""}
      isLoading={isPending}
      onClick={activeUser ? toggle : undefined}
      aria-label={i18next.t("witnesses.vote", { defaultValue: "Vote witness" })}
      aria-pressed={voted}
    />
  );

  return activeUser ? btn : <LoginRequired>{btn}</LoginRequired>;
}
