"use client";

import { useWitnessVote, QueryKeys } from "@ecency/sdk";
import { getWebBroadcastAdapter } from "@/providers/sdk";
import { useActiveUsername } from "@/core/hooks/use-active-username";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { waitForAccount } from "./wait-for-account";

export function useWitnessVoteMutation(witness: string) {
  const username = useActiveUsername();
  const queryClient = useQueryClient();

  const adapter = getWebBroadcastAdapter();
  const { mutateAsync: witnessVote } = useWitnessVote(username, { adapter });

  const witnessVotesKey = QueryKeys.witnesses.votes(username);

  const setVoted = (isVoted: boolean) =>
    queryClient.setQueryData<string[]>(witnessVotesKey, (old) => {
      const others = (old ?? []).filter((v) => v !== witness);
      return isVoted ? [...others, witness] : others;
    });

  // Another vote may be on its way: a list that is read now can lack it, so the last one reads it.
  const isLast = () => queryClient.isMutating({ mutationKey: ["vote-witness", username] }) === 1;

  return useMutation({
    mutationKey: ["vote-witness", username, witness],
    mutationFn: async ({ approve }: { approve: boolean }) => {
      if (!username) {
        throw new Error("[VoteWitness] – no active user");
      }

      await witnessVote({ witness, approve });

      const account = await waitForAccount(
        queryClient,
        username,
        ({ witness_votes }) => (witness_votes ?? []).includes(witness) === approve
      );
      if (isLast()) {
        if (account) {
          queryClient.setQueryData(witnessVotesKey, account.witness_votes ?? []);
        } else {
          // No node showed it: what they say counts, not what was hoped for.
          await queryClient.invalidateQueries({ queryKey: witnessVotesKey });
        }
      }
      return approve;
    },
    onMutate: async ({ approve }) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: witnessVotesKey });
      setVoted(approve);
    },
    onError: async (_err, { approve }) => {
      setVoted(!approve);
      if (isLast()) await queryClient.invalidateQueries({ queryKey: witnessVotesKey });
    }
  });
}
