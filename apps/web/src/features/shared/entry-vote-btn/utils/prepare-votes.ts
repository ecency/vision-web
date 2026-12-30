import { parseAsset, parseDate } from "@/utils";
import { Entry, Vote } from "@/entities";

export function prepareVotes(entry: Entry, votes: Vote[]): Vote[] {
  // `payout` is the whole amount already; the three values are its parts.
  const totalPayout =
    entry.payout ||
    parseAsset(entry.pending_payout_value).amount +
      parseAsset(entry.author_payout_value).amount +
      parseAsset(entry.curator_payout_value).amount;

  const voteRshares = votes && votes.reduce((a, b) => a + Number(b.rshares), 0);
  const ratio = totalPayout / voteRshares;

  return votes.map((a) => {
    const rew = Number(a.rshares) * ratio;

    return Object.assign({}, a, {
      reward: rew,
      timestamp: parseDate(a.time).getTime(),
      percent: a.percent / 100
    });
  });
}
