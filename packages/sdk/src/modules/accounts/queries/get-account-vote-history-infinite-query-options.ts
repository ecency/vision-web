import { InfiniteData, infiniteQueryOptions } from "@tanstack/react-query";
import { CONFIG } from "@/modules/core/config";
import { QueryKeys } from "@/modules/core";
import { Entry } from "@/modules/posts/types";
import { getPostQueryOptions } from "@/modules/posts/queries";
import { callRPC } from "@/modules/core/hive-tx";
import { isAnswerError } from "@/hive-tx/helpers/call";

interface VoteOperationDetails {
  voter: string;
  author: string;
  permlink: string;
  weight: number;
}

interface AccountVoteHistoryItem {
  timestamp: string;
  op: [string, VoteOperationDetails];
}

type AccountVoteHistoryRecord = [number, AccountVoteHistoryItem];

interface VoteHistoryResult extends VoteOperationDetails {
  num: number;
  timestamp: string;
}

export interface VoteHistoryPageParam {
  start: number;
}

export interface VoteHistoryPage {
  lastDate: number;
  lastItemFetched: number;
  entries: Entry[];
}

// A post, not an error or null. Not keyed on `active_votes`: bridge v2 reads
// no longer carry it, which made every post look like a non-entry.
function isEntry(x: unknown): x is Entry {
  return (
    !!x &&
    typeof x === "object" &&
    typeof (x as Entry).author === "string" &&
    typeof (x as Entry).permlink === "string"
  );
}

/**
 * Calculate days since a date
 */
function getDays(createdDate: string): number {
  const past = new Date(createdDate);
  const now = new Date();
  const diffMs = now.getTime() - past.getTime();
  return diffMs / (1000 * 60 * 60 * 24);
}

/**
 * Get account vote history with entries
 *
 * @param username - Account name to get vote history for
 * @param limit - Number of history items per page (default: 20)
 * @param filters - Additional filters to pass to get_account_history
 * @param dayLimit - Only include votes from last N days (default: 7)
 */
export function getAccountVoteHistoryInfiniteQueryOptions<F>(
  username: string,
  options?: {
    limit?: number;
    filters?: F[];
    dayLimit?: number;
  }
) {
  const { limit = 20, filters = [], dayLimit = 7.0 } = options ?? {};

  return infiniteQueryOptions<
    VoteHistoryPage,
    Error,
    InfiniteData<VoteHistoryPage, VoteHistoryPageParam>,
    (string | number)[],
    VoteHistoryPageParam
  >({
    queryKey: QueryKeys.accounts.voteHistory(username, limit),
    initialPageParam: { start: -1 },

    queryFn: async ({ pageParam }: { pageParam: VoteHistoryPageParam }) => {
      const { start } = pageParam;

      // A node refuses to read more items than there are from `start` down to 0.
      const pageLimit = start < 0 ? limit : Math.min(limit, start + 1);
      const response = (await callRPC("condenser_api.get_account_history", [username, start, pageLimit, ...filters])) as AccountVoteHistoryRecord[];

      const mappedResults: VoteHistoryResult[] = response.map(([num, historyObj]) => ({
        ...historyObj.op[1],
        num,
        timestamp: historyObj.timestamp,
      }));

      const result = mappedResults.filter(
        (filtered) =>
          filtered.voter === username &&
          filtered.weight !== 0 &&
          getDays(filtered.timestamp) <= dayLimit
      );

      const entries: Entry[] = [];
      for (const obj of result) {
        try {
          const post = await CONFIG.queryClient.fetchQuery(
            getPostQueryOptions(obj.author, obj.permlink)
          );
          if (isEntry(post)) entries.push(post);
        } catch (e) {
          // A post its author deleted since is left out. A read that failed is no such answer.
          if (!isAnswerError(e)) throw e;
        }
      }

      const [firstHistory] = response;

      return {
        lastDate: firstHistory ? getDays(firstHistory[1].timestamp) : 0,
        // Nothing found from `start` on: the history ends here.
        lastItemFetched: firstHistory ? firstHistory[0] : 0,
        entries,
      };
    },

    // `start` is included in a page, so the next one starts below the oldest item read.
    getNextPageParam: ({ lastDate, lastItemFetched }: VoteHistoryPage) =>
      lastItemFetched > 0 && lastDate <= dayLimit ? { start: lastItemFetched - 1 } : undefined,
  });
}
