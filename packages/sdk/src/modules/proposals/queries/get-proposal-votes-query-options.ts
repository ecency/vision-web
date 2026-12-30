import { InfiniteData, infiniteQueryOptions } from "@tanstack/react-query";
import { ProposalVote } from "../types";
import { FullAccount } from "@/modules/accounts";
import { parseAccounts } from "@/modules/accounts/utils";
import { callRPC } from "@/modules/core/hive-tx";

// One page = array of enriched vote rows
export type ProposalVoteRow = {
  id: number;
  voter: string;
  voterAccount: FullAccount;
};

type Cursor = string; // we paginate by last voter name

/** The longest answer a node gives. */
const MAX_ROWS = 1000;

/**
 * Get proposal votes with pagination and enriched voter account data
 *
 * @param proposalId - The proposal ID
 * @param voter - Starting voter for pagination
 * @param limit - Number of votes per page
 */
export function getProposalVotesInfiniteQueryOptions(
  proposalId: number,
  voter: string,
  limit: number
) {
  // A node starts with the voter it is given: every page after the first one asks for one row more,
  // and leaves the first out.
  const nextLimit = Math.min(limit + 1, MAX_ROWS);

  return infiniteQueryOptions<
    ProposalVoteRow[],
    Error,
    InfiniteData<ProposalVoteRow[], Cursor>,
    (string | number)[],
    Cursor
  >({
    queryKey: ["proposals", "votes", proposalId, voter, limit],
    initialPageParam: voter as Cursor,
    refetchOnMount: true,
    staleTime: 0, // Always refetch on mount

    queryFn: async ({ pageParam }: { pageParam: Cursor }) => {
      const startParam = pageParam ?? voter;
      const isFirstPage = startParam === voter;

      const response = (await callRPC("condenser_api.list_proposal_votes", [
        [proposalId, startParam],
        isFirstPage ? limit : nextLimit,
        "by_proposal_voter",
      ])) as ProposalVote[];

      const list = response
        .filter((x) => x.proposal?.proposal_id === proposalId)
        .filter((x) => isFirstPage || x.voter !== startParam)
        .map((x) => ({ id: x.id, voter: x.voter }));

      const rawAccounts = await callRPC("condenser_api.get_accounts", [list.map((l) => l.voter)]);
      const accounts = parseAccounts(rawAccounts);

      const page: ProposalVoteRow[] = list.map((i) => ({
        ...i,
        voterAccount: accounts.find((a) => i.voter === a.name)!,
      }));

      return page;
    },

    getNextPageParam: (lastPage: ProposalVoteRow[], _pages, lastPageParam): Cursor | undefined => {
      const full = lastPageParam === voter ? limit : nextLimit - 1;
      // Shorter than asked for: the votes of this proposal are over.
      if (!lastPage?.length || lastPage.length < full) {
        return undefined;
      }

      const next = lastPage[lastPage.length - 1].voter;
      // Only the page of one single voter ends where it started.
      return next === lastPageParam ? undefined : next;
    },
  });
}
