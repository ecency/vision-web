import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIG } from "@/modules/core";
import {
  getCommunityRecapRequest,
  getOwnerRecapRequest,
  getRecapRequest,
  setRecapVisibilityRequest
} from "./api";
import { RecapApiError } from "./errors";
import { parseAccountRecap, parseCommunityRecap } from "./parse";
import { getCommunityRecapQueryOptions, getRecapQueryOptions } from "./queries";

const HOST = "https://ecency.com";
const fetchMock = vi.fn();
const answer = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body
});

const META = { year: 2026, computed_at: "2026-12-17T04:24:01+01:00", final: false };

function accountJson(extra: Record<string, unknown> = {}) {
  return {
    year: 2026,
    light: false,
    posts: 325,
    waves: 1749,
    words: 243086,
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    account: "melinda010100",
    persona: "builder",
    comments: 12445,
    first_day: "2026-01-01",
    supported: [{ votes: 169, account: "cagolistic", replies: 199 }],
    top_posts: [
      {
        image: "https://images.example/a.jpg",
        title: "People and dogs at the market.",
        votes: 1100,
        created: "2026-08-30T04:12:36",
        comments: 21,
        permlink: "people-and-dogs-at-the",
        community: "hive-125125"
      }
    ],
    supporters: [{ votes: 312, account: "pixresteemer", replies: 316 }],
    votes_cast: 12456,
    active_days: 348,
    communities: [
      {
        posts: 146,
        authors: 999,
        comments: 1695,
        community: "hive-125125",
        author_rank: 4,
        commenter_top_percent: 1
      }
    ],
    quests_done: 552,
    top_percent: { posts: 4, waves: 3, words: 2, comments: 1 },
    ecency_posts: 325,
    member_since: "2017-05-06",
    busiest_month: 4,
    new_followers: 425,
    longest_streak: 324,
    busiest_weekday: 3,
    previous_year_posts: 316,
    ...extra
  };
}

describe("recap parser", () => {
  it("reads the account answer", () => {
    const recap = parseAccountRecap(accountJson(), "melinda010100", 2026);
    expect(recap).toMatchObject({
      account: "melinda010100",
      year: 2026,
      persona: "builder",
      posts: 325,
      activeDays: 348,
      busiestMonth: 4,
      previousYearPosts: 316,
      topPercent: { posts: 4, comments: 1 }
    });
    expect(recap?.topPosts[0]).toMatchObject({ permlink: "people-and-dogs-at-the", community: "hive-125125" });
    expect(recap?.communities[0]).toMatchObject({ authorRank: 4, commenterTopPercent: 1 });
  });

  it("keeps no money from a public answer, even when one carries it", () => {
    const recap = parseAccountRecap(
      accountJson({ rewards: { author_hp: 1 }, points: 99, points_activity: 9, points_delegation: 90 }),
      "melinda010100",
      2026
    ) as unknown as Record<string, unknown>;
    expect(recap).not.toBeNull();
    for (const key of ["rewards", "points", "pointsActivity", "pointsDelegation", "points_activity"]) {
      expect(recap).not.toHaveProperty(key);
    }
  });

  it("refuses another account, another year, an unknown persona or a malformed answer", () => {
    expect(parseAccountRecap(accountJson(), "someone-else", 2026)).toBeNull();
    expect(parseAccountRecap(accountJson(), "melinda010100", 2025)).toBeNull();
    expect(parseAccountRecap(accountJson({ persona: "wizard" }), "melinda010100", 2026)).toBeNull();
    expect(parseAccountRecap(accountJson({ posts: "many" }), "melinda010100", 2026)).toBeNull();
    expect(parseAccountRecap(accountJson({ months: [1, 2] }), "melinda010100", 2026)).toBeNull();
    expect(parseAccountRecap(null, "melinda010100", 2026)).toBeNull();
  });

  it("drops list rows it cannot read instead of the whole recap", () => {
    const recap = parseAccountRecap(
      accountJson({ supporters: [{ account: 5 }, { votes: 1, account: "ok-one", replies: 0 }] }),
      "melinda010100",
      2026
    );
    expect(recap?.supporters.map((s) => s.account)).toEqual(["ok-one"]);
  });

  it("reads the community answer", () => {
    const recap = parseCommunityRecap(
      {
        year: 2026,
        posts: 5933,
        months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        comments: 28806,
        community: "hive-125125",
        top_posts: [
          { image: null, title: "T", votes: 1100, author: "melinda010100", comments: 21, permlink: "p" }
        ],
        commenters: 1790,
        top_authors: [{ posts: 277, account: "cryptoyzzy" }],
        most_replies: [{ account: "melinda010100", comments: 1695 }],
        busiest_month: 7,
        active_authors: 1013,
        first_time_authors: 746
      },
      "hive-125125",
      2026
    );
    expect(recap).toMatchObject({ community: "hive-125125", activeAuthors: 1013, firstTimeAuthors: 746 });
    expect(recap?.topAuthors[0].account).toBe("cryptoyzzy");
    expect(parseCommunityRecap({ year: 2026, community: "hive-1" }, "hive-125125", 2026)).toBeNull();
  });
});

describe("recap requests", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    CONFIG.privateApiHost = HOST;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gets the public recap by year and account", async () => {
    fetchMock.mockResolvedValue(answer(200, { meta: META, recap: accountJson() }));
    const result = await getRecapRequest(2026, "@Melinda010100");
    expect(String(fetchMock.mock.calls[0][0])).toBe(`${HOST}/private-api/recap/2026/melinda010100`);
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.meta).toEqual({ year: 2026, computedAt: META.computed_at, final: false });
  });

  it("turns a 404 with a reason into an unavailable recap", async () => {
    for (const reason of ["hidden", "not_eligible", "not_found"] as const) {
      fetchMock.mockResolvedValueOnce(answer(404, { reason }));
      expect(await getRecapRequest(2026, "melinda010100")).toEqual({ status: "unavailable", reason });
    }
    fetchMock.mockResolvedValueOnce(answer(404, { reason: "too_few_posts", posts: 6 }));
    expect(await getCommunityRecapRequest(2026, "hive-125125")).toEqual({
      status: "unavailable",
      reason: "too_few_posts",
      posts: 6
    });
  });

  it("throws on a server error or an answer it cannot read, so the page can offer a retry", async () => {
    fetchMock.mockResolvedValueOnce(answer(502, {}));
    await expect(getRecapRequest(2026, "melinda010100")).rejects.toThrow();
    fetchMock.mockResolvedValueOnce(answer(200, { meta: META, recap: { account: "someone-else" } }));
    await expect(getRecapRequest(2026, "melinda010100")).rejects.toThrow();
  });

  it("asks for the owner's recap with the session code and reads rewards, the Points split and the hidden flag", async () => {
    fetchMock.mockResolvedValue(
      answer(200, {
        meta: META,
        hidden: true,
        recap: accountJson({
          rewards: { author_hp: 5627.578, author_hbd: 29.086, author_hive: 5321.286, curation_hp: 4342.617 },
          points_activity: 32617.6,
          points_delegation: 995951.666
        })
      })
    );
    const owner = await getOwnerRecapRequest("CODE", 2026, "melinda010100");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`${HOST}/private-api/recap/owner`);
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ code: "CODE", year: 2026 });
    expect(owner.hidden).toBe(true);
    expect(owner.rewards).toEqual({
      authorHp: 5627.578,
      authorHbd: 29.086,
      authorHive: 5321.286,
      curationHp: 4342.617,
      pointsActivity: 32617.6,
      pointsDelegation: 995951.666
    });
  });

  it("tells the owner why there is no recap, apart from a request that failed", async () => {
    fetchMock.mockResolvedValueOnce(answer(404, { reason: "not_eligible" }));
    await expect(getOwnerRecapRequest("CODE", 2026, "melinda010100")).rejects.toMatchObject({
      status: 404,
      reason: "not_eligible"
    });
    for (const failed of [answer(404, {}), answer(502, { reason: "not_eligible" }), answer(404, { reason: "other" })]) {
      fetchMock.mockResolvedValueOnce(failed);
      const error = await getOwnerRecapRequest("CODE", 2026, "melinda010100").catch((e) => e);
      expect(error).toBeInstanceOf(RecapApiError);
      expect(error.reason).toBeUndefined();
    }
  });

  it("reads an owner snapshot written before the Points split as no Points", async () => {
    fetchMock.mockResolvedValue(
      answer(200, {
        meta: META,
        hidden: false,
        recap: accountJson({
          rewards: { author_hp: 1, author_hbd: 2, author_hive: 0, curation_hp: 3 },
          points: 1119453.5
        })
      })
    );
    const owner = await getOwnerRecapRequest("CODE", 2026, "melinda010100");
    expect(owner.rewards).toMatchObject({ pointsActivity: 0, pointsDelegation: 0 });
  });

  it("leaves DMCA-listed posts out of the top posts", async () => {
    const saved = CONFIG.dmcaPatterns;
    CONFIG.dmcaPatterns = ["@melinda010100/people-and-dogs-at-the", "@ph1102/flagged"];
    try {
      fetchMock.mockResolvedValueOnce(answer(200, { meta: META, recap: accountJson() }));
      const account = await getRecapRequest(2026, "melinda010100");
      expect(account.status === "ok" && account.recap.topPosts).toEqual([]);
      fetchMock.mockResolvedValueOnce(
        answer(200, {
          meta: META,
          recap: {
            year: 2026, posts: 1, comments: 1, community: "hive-125125", active_authors: 1,
            first_time_authors: 0, commenters: 1, busiest_month: 1, months: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            top_posts: [
              { image: null, title: "x", votes: 1, author: "ph1102", comments: 0, permlink: "flagged" },
              { image: null, title: "y", votes: 1, author: "ph1102", comments: 0, permlink: "kept" }
            ],
            top_authors: [], most_replies: []
          }
        })
      );
      const community = await getCommunityRecapRequest(2026, "hive-125125");
      expect(community.status === "ok" && community.recap.topPosts.map((p) => p.permlink)).toEqual(["kept"]);
    } finally {
      CONFIG.dmcaPatterns = saved;
    }
  });

  it("query builders are off without a name and refuse to fetch one", async () => {
    expect(getRecapQueryOptions(2026, undefined).enabled).toBe(false);
    expect(getCommunityRecapQueryOptions(2026, "").enabled).toBe(false);
    const fn = getRecapQueryOptions(2026, "").queryFn as unknown as () => Promise<unknown>;
    await expect(fn()).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the year and the new hidden value", async () => {
    fetchMock.mockResolvedValue(answer(200, { hidden: true }));
    expect(await setRecapVisibilityRequest("CODE", 2026, true)).toEqual({ hidden: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`${HOST}/private-api/recap/visibility`);
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ code: "CODE", year: 2026, hidden: true });
    fetchMock.mockResolvedValue(answer(401, "Unauthorized"));
    await expect(setRecapVisibilityRequest("CODE", 2026, false)).rejects.toThrow();
  });
});
