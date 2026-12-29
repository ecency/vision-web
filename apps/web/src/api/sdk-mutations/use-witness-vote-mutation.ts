"use client";

import { useWitnessVote, QueryKeys } from "@ecency/sdk";
import { getWebBroadcastAdapter } from "@/providers/sdk";
import { useActiveUsername } from "@/core/hooks/use-active-username";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rememberWitnessVote, withRecentWitnessVotes } from "@/utils/recent-witness-votes";
import { waitForAccount } from "./wait-for-account";

export function useWitnessVoteMutation(witness: string) {
  const username = useActiveUsername();
  const queryClient = useQueryClient();

  const adapter = getWebBroadcastAdapter();
  const { mutateAsync: witnessVote } = useWitnessVote(username, { adapter });

  const witnessVotesKey = QueryKeys.witnesses.votes(username);

  return useMutation({
    mutationKey: ["vote-witness", username, witness],
    mutationFn: async ({ approve }: { approve: boolean }) => {
      if (!username) {
        throw new Error("[VoteWitness] – no active user");
      }

      // Lists that are read from now on have it, whichever node answers.
      const { wasSent, forget } = rememberWitnessVote(username, witness, approve);
      // Without a list nothing is known about the other votes either.
      const show = (change: (votes: string[]) => string[]) =>
        queryClient.setQueryData<string[]>(
          witnessVotesKey,
          (votes) => votes && withRecentWitnessVotes(username, change(votes))
        );
      show((votes) => votes);

      try {
        await witnessVote({ witness, approve });
        wasSent();
      } catch (error) {
        forget();
        show((votes) => {
          const others = votes.filter((name) => name !== witness);
          return approve ? others : [...others, witness];
        });
        await queryClient.invalidateQueries({ queryKey: witnessVotesKey });
        throw error;
      }

      const account = await waitForAccount(
        queryClient,
        username,
        ({ witness_votes }) => (witness_votes ?? []).includes(witness) === approve
      );
      if (account) {
        queryClient.setQueryData(
          witnessVotesKey,
          withRecentWitnessVotes(username, account.witness_votes ?? [])
        );
      } else {
        // No node showed it: what they say counts, not what was hoped for.
        forget();
        await queryClient.invalidateQueries({ queryKey: witnessVotesKey });
      }
      return approve;
    }
  });
}
