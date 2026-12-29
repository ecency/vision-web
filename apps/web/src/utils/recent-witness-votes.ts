/** Signing may take as long as this, with a key to type or a wallet on a phone. */
const SIGNING_MS = 10 * 60_000;
/** A node may answer with the votes from before one for as long as this: the operation itself lives that long. */
const SETTLE_MS = 60_000;

interface RecentVote {
  isGiven: boolean;
  until: number;
  /** the vote on the same witness before this one, which counts again when this one fails */
  before?: RecentVote;
  hasFailed?: boolean;
}

/** What was voted here a moment ago, by account and witness. */
const recentVotes = new Map<string, Map<string, RecentVote>>();

/** Remembers a vote that is on its way, and is told when it was sent or did not get there. */
export function rememberWitnessVote(username: string, witness: string, isGiven: boolean) {
  const votes = recentVotes.get(username) ?? new Map<string, RecentVote>();
  recentVotes.set(username, votes);
  const vote: RecentVote = {
    isGiven,
    until: Date.now() + SIGNING_MS,
    before: votes.get(witness)
  };
  votes.set(witness, vote);

  return {
    wasSent() {
      vote.until = Date.now() + SETTLE_MS;
    },
    forget() {
      vote.hasFailed = true;
      if (votes.get(witness) !== vote) return;
      let last: RecentVote | undefined = vote;
      while (last?.hasFailed) last = last.before;
      if (last) {
        votes.set(witness, last);
      } else {
        votes.delete(witness);
      }
    }
  };
}

/** The chain takes all votes of an account that gets a proxy. */
export function forgetWitnessVotes(username: string) {
  recentVotes.delete(username);
}

/** The votes of an account as a node answered them, with what was voted here since. */
export function withRecentWitnessVotes(username: string, answer: string[]): string[] {
  let votes = answer;
  for (const [witness, { isGiven, until }] of recentVotes.get(username) ?? []) {
    if (until <= Date.now()) continue;
    votes = votes.filter((name) => name !== witness);
    if (isGiven) votes = [...votes, witness];
  }
  return votes;
}
