import type { AccountRecap, RecapMeta, RecapRewards } from "@ecency/sdk";

export const META: RecapMeta = { year: 2026, computedAt: "2026-12-17T03:24:01Z", final: false };

export function recapFixture(extra: Partial<AccountRecap> = {}): AccountRecap {
  return {
    account: "demo.user",
    year: 2026,
    light: false,
    persona: "builder",
    posts: 48,
    comments: 312,
    waves: 96,
    words: 61400,
    ecencyPosts: 40,
    activeDays: 212,
    longestStreak: 23,
    votesCast: 2940,
    newFollowers: 318,
    questsDone: 64,
    firstDay: "2026-01-02",
    memberSince: "2021-03-01",
    busiestMonth: 3,
    busiestWeekday: 6,
    months: [5, 6, 30, 4, 8, 9, 10, 11, 12, 13, 14, 15],
    previousYearPosts: 21,
    topPercent: { posts: 3, comments: 10 },
    topPosts: [
      {
        permlink: "workshop",
        title: "Rebuilding my grandfather's workshop",
        image: null,
        community: "hive-100001",
        created: "2026-03-08T10:00:00",
        votes: 186,
        comments: 54
      }
    ],
    supporters: [{ account: "maple.writes", votes: 41, replies: 12 }],
    supported: [{ account: "toolbox.tom", votes: 38, replies: 20 }],
    communities: [
      { community: "hive-100001", posts: 30, comments: 40, authors: 1203, authorRank: 4, commenterTopPercent: 5 }
    ],
    ...extra
  };
}

export const REWARDS: RecapRewards = {
  authorHp: 1284.5,
  authorHbd: 212.25,
  authorHive: 0,
  curationHp: 436.1,
  pointsActivity: 18750,
  pointsDelegation: 99000
};
