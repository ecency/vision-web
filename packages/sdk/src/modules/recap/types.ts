/**
 * A year recap ("your year on Hive"), as the recap API serves it. Built nightly
 * from chain data plus Ecency Points; a year is `final` once it has ended and
 * its recap was rebuilt for the last time.
 *
 * The public answer carries no money: rewards and Points are only in the
 * owner's answer ({@link OwnerRecap}), which needs the owner's session.
 */
export type RecapPersona =
  | "builder"
  | "lens"
  | "chronicler"
  | "conversationalist"
  | "wave_rider"
  | "patron"
  | "newcomer"
  | "regular";

export interface RecapMeta {
  year: number;
  computedAt: string;
  final: boolean;
}

export interface RecapTopPost {
  permlink: string;
  title: string;
  image: string | null;
  community: string | null;
  created: string;
  votes: number;
  comments: number;
}

/** Someone who voted for and replied to the account, or whom the account supported. */
export interface RecapPerson {
  account: string;
  votes: number;
  replies: number;
}

export interface RecapCommunity {
  community: string;
  posts: number;
  comments: number;
  authors: number;
  /** The account's rank among the community's authors, when it posted there. */
  authorRank: number | null;
  /** Top N percent of the community's commenters, when it commented there. */
  commenterTopPercent: number | null;
}

export interface AccountRecap {
  account: string;
  year: number;
  /** A short year: the recap is shown as its short version. */
  light: boolean;
  persona: RecapPersona;
  posts: number;
  comments: number;
  waves: number;
  words: number;
  ecencyPosts: number;
  activeDays: number;
  longestStreak: number;
  votesCast: number;
  newFollowers: number;
  questsDone: number;
  firstDay: string | null;
  memberSince: string | null;
  /** 1 to 12, or null when nothing was written. */
  busiestMonth: number | null;
  /** 0 (Monday) to 6 (Sunday), or null. */
  busiestWeekday: number | null;
  /** Items written per month, January first. */
  months: number[];
  previousYearPosts: number | null;
  /** Top N percent on Hive per measure (posts, comments, waves, words). */
  topPercent: Partial<Record<"posts" | "comments" | "waves" | "words", number>>;
  topPosts: RecapTopPost[];
  supporters: RecapPerson[];
  supported: RecapPerson[];
  communities: RecapCommunity[];
}

/** Money the owner made in the year; only the owner's answer has it. */
export interface RecapRewards {
  authorHp: number;
  authorHbd: number;
  authorHive: number;
  curationHp: number;
  /** Ecency Points from activity: check-ins, posting, quests, referrals. */
  pointsActivity: number;
  /** Ecency Points paid for delegating to Ecency. */
  pointsDelegation: number;
}

export interface OwnerRecap {
  meta: RecapMeta;
  recap: AccountRecap;
  rewards: RecapRewards;
  /** The owner hid this year's recap from visitors. */
  hidden: boolean;
}

export interface CommunityRecapAuthor {
  account: string;
  posts: number;
}

export interface CommunityRecapCommenter {
  account: string;
  comments: number;
}

export interface CommunityRecapPost {
  author: string;
  permlink: string;
  title: string;
  image: string | null;
  votes: number;
  comments: number;
}

export interface CommunityRecap {
  community: string;
  year: number;
  posts: number;
  comments: number;
  activeAuthors: number;
  firstTimeAuthors: number;
  commenters: number;
  busiestMonth: number | null;
  months: number[];
  topPosts: CommunityRecapPost[];
  topAuthors: CommunityRecapAuthor[];
  mostReplies: CommunityRecapCommenter[];
}

/**
 * Why there is no recap to show. `hidden`: the owner hid it; `not_eligible`:
 * nothing to recap (no activity, or an excluded bot); `too_few_posts`: a
 * community below the minimum; `not_found`: an unknown account or year.
 */
export type RecapUnavailableReason = "hidden" | "not_eligible" | "too_few_posts" | "not_found";

export type RecapResult<T> =
  | { status: "ok"; meta: RecapMeta; recap: T }
  | { status: "unavailable"; reason: RecapUnavailableReason; posts?: number };
