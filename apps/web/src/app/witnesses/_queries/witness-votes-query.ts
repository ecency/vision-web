import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { withRecentWitnessVotes } from "@/utils/recent-witness-votes";
import { getAccountFullQueryOptions, QueryKeys } from "@ecency/sdk";

/** Read when it is asked for: an account of the last render still has the votes from before a vote. */
const votesOf = async (queryClient: QueryClient, username: string | undefined) =>
  username
    ? withRecentWitnessVotes(
        username,
        (await queryClient.fetchQuery(getAccountFullQueryOptions(username)))?.witness_votes ?? []
      )
    : [];

export function useWitnessVotesQuery() {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();

  const { activeUser } = useActiveAccount();
  const { data: activeUserAccount } = useQuery(getAccountFullQueryOptions(activeUser?.username));
  const { data: urlParamAccount } = useQuery(
    getAccountFullQueryOptions(searchParams?.get("username") ?? searchParams?.get("account") ?? "")
  );

  const resolvedUsername = urlParamAccount?.name ?? activeUserAccount?.name;

  return useQuery({
    queryKey: QueryKeys.witnesses.votes(resolvedUsername),
    queryFn: () => votesOf(queryClient, resolvedUsername)
  });
}

/** The signed-in account's own votes, whichever account the page is about. */
export function useActiveUserWitnessVotesQuery() {
  const queryClient = useQueryClient();
  const { activeUser } = useActiveAccount();
  const { data: account } = useQuery(getAccountFullQueryOptions(activeUser?.username));

  return useQuery({
    queryKey: QueryKeys.witnesses.votes(activeUser?.username),
    queryFn: () => votesOf(queryClient, activeUser?.username),
    enabled: !!activeUser && !!account
  });
}
