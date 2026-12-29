"use client";

import { QueryKeys, useWitnessProxy, type WitnessProxyPayload } from "@ecency/sdk";
import { getWebBroadcastAdapter } from "@/providers/sdk";
import { useActiveUsername } from "@/core/hooks/use-active-username";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { forgetWitnessVotes, withRecentWitnessVotes } from "@/utils/recent-witness-votes";
import { waitForAccount } from "./wait-for-account";

export function useWitnessProxyMutation() {
  const username = useActiveUsername();
  const queryClient = useQueryClient();
  const adapter = getWebBroadcastAdapter();
  const { mutateAsync: setWitnessProxy } = useWitnessProxy(username, { adapter });

  return useMutation({
    mutationKey: ["witness-proxy", username],
    mutationFn: async ({ proxy }: WitnessProxyPayload) => {
      if (!username) {
        throw new Error("[WitnessProxy] no active user");
      }

      await setWitnessProxy({ proxy });
      forgetWitnessVotes(username);
      // The page is drawn from the account, and has to show the new proxy when the button is done.
      const account = await waitForAccount(
        queryClient,
        username,
        (account) => (account.proxy ?? "") === proxy
      );
      // The chain takes the votes of an account that gets a proxy.
      const votesKey = QueryKeys.witnesses.votes(username);
      if (account) {
        queryClient.setQueryData(
          votesKey,
          withRecentWitnessVotes(username, account.witness_votes ?? [])
        );
      } else {
        await queryClient.invalidateQueries({ queryKey: votesKey });
      }
    }
  });
}
