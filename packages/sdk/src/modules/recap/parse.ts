import type {
  AccountRecap,
  CommunityRecap,
  CommunityRecapAuthor,
  CommunityRecapCommenter,
  CommunityRecapPost,
  RecapCommunity,
  RecapMeta,
  RecapPerson,
  RecapPersona,
  RecapRewards,
  RecapTopPost
} from "./types";

/**
 * Strict readers for the recap API. A recap is rendered as a story with many
 * figures; reading a changed or broken answer field by field means a page
 * either shows real numbers or a retry, never NaN or another account's year.
 *
 * The account reader copies only the fields of {@link AccountRecap}. Money
 * (rewards, Points) is read by {@link parseRecapRewards} from the owner's
 * answer alone, so a public answer that still carried it could not leak it
 * into a visitor's view.
 */

const PERSONAS: RecapPersona[] = [
  "builder",
  "lens",
  "chronicler",
  "conversationalist",
  "wave_rider",
  "patron",
  "newcomer",
  "regular"
];

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isAmount = isCount;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const optCount = (v: unknown): number | null => (isCount(v) ? v : null);

function list<T>(input: unknown, read: (row: Raw) => T | null): T[] {
  if (!Array.isArray(input)) return [];
  return input.flatMap((row) => {
    const value = isObject(row) ? read(row) : null;
    return value ? [value] : [];
  });
}

function months(input: unknown): number[] | null {
  return Array.isArray(input) && input.length === 12 && input.every(isCount) ? [...input] : null;
}

const person = (r: Raw): RecapPerson | null =>
  str(r.account) && isCount(r.votes) && isCount(r.replies)
    ? { account: r.account as string, votes: r.votes, replies: r.replies }
    : null;

const topPost = (r: Raw): RecapTopPost | null =>
  str(r.permlink) && typeof r.title === "string" && isCount(r.votes) && isCount(r.comments)
    ? {
        permlink: r.permlink as string,
        title: r.title,
        image: str(r.image),
        community: str(r.community),
        created: str(r.created) ?? "",
        votes: r.votes,
        comments: r.comments
      }
    : null;

const community = (r: Raw): RecapCommunity | null =>
  str(r.community) && isCount(r.posts) && isCount(r.comments)
    ? {
        community: r.community as string,
        posts: r.posts,
        comments: r.comments,
        authors: isCount(r.authors) ? r.authors : 0,
        authorRank: optCount(r.author_rank),
        commenterTopPercent: optCount(r.commenter_top_percent)
      }
    : null;

function topPercent(input: unknown): AccountRecap["topPercent"] {
  if (!isObject(input)) return {};
  const out: AccountRecap["topPercent"] = {};
  for (const key of ["posts", "comments", "waves", "words"] as const) {
    if (isCount(input[key])) out[key] = input[key] as number;
  }
  return out;
}

const COUNTS = [
  "posts",
  "comments",
  "waves",
  "words",
  "ecency_posts",
  "active_days",
  "longest_streak",
  "votes_cast",
  "new_followers",
  "quests_done"
] as const;

export function parseRecapMeta(input: unknown, year: number): RecapMeta | null {
  if (!isObject(input) || input.year !== year || typeof input.final !== "boolean") return null;
  return { year, computedAt: str(input.computed_at) ?? "", final: input.final };
}

export function parseAccountRecap(input: unknown, account: string, year: number): AccountRecap | null {
  if (!isObject(input) || input.account !== account || input.year !== year) return null;
  if (!PERSONAS.includes(input.persona as RecapPersona) || typeof input.light !== "boolean") return null;
  if (!COUNTS.every((key) => isCount(input[key]))) return null;
  const perMonth = months(input.months);
  if (!perMonth) return null;
  const month = optCount(input.busiest_month);
  const weekday = optCount(input.busiest_weekday);
  return {
    account,
    year,
    light: input.light,
    persona: input.persona as RecapPersona,
    posts: input.posts as number,
    comments: input.comments as number,
    waves: input.waves as number,
    words: input.words as number,
    ecencyPosts: input.ecency_posts as number,
    activeDays: input.active_days as number,
    longestStreak: input.longest_streak as number,
    votesCast: input.votes_cast as number,
    newFollowers: input.new_followers as number,
    questsDone: input.quests_done as number,
    firstDay: str(input.first_day),
    memberSince: str(input.member_since),
    busiestMonth: month !== null && month >= 1 && month <= 12 ? month : null,
    busiestWeekday: weekday !== null && weekday <= 6 ? weekday : null,
    months: perMonth,
    previousYearPosts: optCount(input.previous_year_posts),
    topPercent: topPercent(input.top_percent),
    topPosts: list(input.top_posts, topPost),
    supporters: list(input.supporters, person),
    supported: list(input.supported, person),
    communities: list(input.communities, community)
  };
}

/**
 * Rewards and the Points split from the owner's answer; null unless the
 * rewards are all there. The Points split is newer than the snapshots: one
 * written before it has neither field, and reads as no Points (the screen
 * leaves zero figures out) until the nightly batch rewrites it.
 */
export function parseRecapRewards(input: unknown): RecapRewards | null {
  if (!isObject(input) || !isObject(input.rewards)) return null;
  const r = input.rewards;
  if (![r.author_hp, r.author_hbd, r.author_hive, r.curation_hp].every(isAmount)) return null;
  const points = (v: unknown) => (v === undefined ? 0 : isAmount(v) ? v : null);
  const activity = points(input.points_activity);
  const delegation = points(input.points_delegation);
  if (activity === null || delegation === null) return null;
  return {
    authorHp: r.author_hp as number,
    authorHbd: r.author_hbd as number,
    authorHive: r.author_hive as number,
    curationHp: r.curation_hp as number,
    pointsActivity: activity,
    pointsDelegation: delegation
  };
}

const communityPost = (r: Raw): CommunityRecapPost | null =>
  str(r.author) && str(r.permlink) && typeof r.title === "string" && isCount(r.votes) && isCount(r.comments)
    ? {
        author: r.author as string,
        permlink: r.permlink as string,
        title: r.title,
        image: str(r.image),
        votes: r.votes,
        comments: r.comments
      }
    : null;

const communityAuthor = (r: Raw): CommunityRecapAuthor | null =>
  str(r.account) && isCount(r.posts) ? { account: r.account as string, posts: r.posts } : null;

const communityCommenter = (r: Raw): CommunityRecapCommenter | null =>
  str(r.account) && isCount(r.comments) ? { account: r.account as string, comments: r.comments } : null;

export function parseCommunityRecap(input: unknown, name: string, year: number): CommunityRecap | null {
  if (!isObject(input) || input.community !== name || input.year !== year) return null;
  const counts = ["posts", "comments", "active_authors", "first_time_authors", "commenters"];
  if (!counts.every((key) => isCount(input[key]))) return null;
  const perMonth = months(input.months);
  if (!perMonth) return null;
  const month = optCount(input.busiest_month);
  return {
    community: name,
    year,
    posts: input.posts as number,
    comments: input.comments as number,
    activeAuthors: input.active_authors as number,
    firstTimeAuthors: input.first_time_authors as number,
    commenters: input.commenters as number,
    busiestMonth: month !== null && month >= 1 && month <= 12 ? month : null,
    months: perMonth,
    topPosts: list(input.top_posts, communityPost),
    topAuthors: list(input.top_authors, communityAuthor),
    mostReplies: list(input.most_replies, communityCommenter)
  };
}
