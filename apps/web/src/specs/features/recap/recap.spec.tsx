import { beforeEach, describe, expect, it, vi } from "vitest";
import i18next from "i18next";
import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithQueryClient } from "@/specs/test-utils";
import { META, recapFixture, REWARDS } from "./fixtures";

const setVisibility = vi.fn();
const ownerRecap = vi.fn();
const publicRecap = vi.fn();
const communityRecap = vi.fn();
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  setRecapVisibilityRequest: (...args: unknown[]) => setVisibility(...args),
  getOwnerRecapRequest: (...args: unknown[]) => ownerRecap(...args),
  getCommunityRecapQueryOptions: (year: number, community: string) => ({
    queryKey: ["recap", "community", year, community],
    queryFn: () => communityRecap(year, community),
    enabled: !!community
  }),
  getRecapQueryOptions: (year: number, account: string) => ({
    queryKey: ["recap", "account", year, account],
    queryFn: () => publicRecap(year, account),
    enabled: !!account
  }),
  // the recap pages read the creation date; no live node lookups from specs
  getAccountFullQueryOptions: (username: string) => ({
    queryKey: ["recap-spec", "account", username],
    queryFn: async () => (CREATED[username] ? { name: username, created: CREATED[username] } : null)
  })
}));
const CREATED: Record<string, string> = { "demo.user": "2023-04-01T10:00:00", "hive-100009": "2022-01-05 09:00:00" };
vi.mock("@/core/caches", async () => ({
  ...(await vi.importActual<object>("@/core/caches")),
  getCommunityCache: (community?: string) => ({
    queryKey: ["recap-spec", "community", community],
    queryFn: async () => (community && CREATED[community] ? { name: community, created_at: CREATED[community] } : null)
  })
}));
const activeAccount = { activeUser: { username: "demo.user" } as { username: string } | null };
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => activeAccount }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/@demo.user/recap/2026"
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  ensureValidToken: async () => "CODE"
}));

import { RecapView } from "@/features/recap/recap-view";
import { RecapStory } from "@/features/recap/recap-story";
import { RecapUnavailable } from "@/features/recap/recap-unavailable";
import { RecapHideSwitch } from "@/features/recap/recap-hide-switch";
import { buildRecapPost } from "@/features/recap/publish-recap";
import { AccountRecapPage } from "@/features/recap/recap-page";
import { RecapBanner } from "@/features/recap/recap-banner";
import { CommunityRecap } from "@/features/recap/community-recap";
import { act } from "@testing-library/react";

// the shared session marker, as the app keeps it while signed in
beforeEach(() => localStorage.setItem("ecency_active_user", JSON.stringify("demo.user")));

describe("recap view", () => {
  it("never shows rewards or Points to a visitor", () => {
    renderWithQueryClient(<RecapView meta={META} recap={recapFixture()} rewards={null} isOwner={false} />);
    expect(screen.queryByText("recap.rewards-title")).toBeNull();
    expect(screen.queryByText("1,284.5")).toBeNull();
    expect(screen.queryByText("18,750")).toBeNull();
    expect(screen.getByText("61,400")).toBeTruthy();
  });

  it("shows the owner the rewards chapter with activity and delegation Points apart", () => {
    renderWithQueryClient(<RecapView meta={META} recap={recapFixture()} rewards={REWARDS} isOwner={true} />);
    expect(screen.getByText("recap.rewards-title")).toBeTruthy();
    expect(screen.getByText("recap.points-activity")).toBeTruthy();
    expect(screen.getByText("18,750")).toBeTruthy();
    expect(screen.getByText("recap.points-delegation")).toBeTruthy();
    expect(screen.getByText("99,000")).toBeTruthy();
  });

  it("shows no zero-value tiles", () => {
    renderWithQueryClient(
      <RecapView meta={META} recap={recapFixture({ waves: 0, newFollowers: 0 })} rewards={null} isOwner={false} />
    );
    expect(screen.queryByText("recap.waves")).toBeNull();
    expect(screen.getByText("recap.posts")).toBeTruthy();
  });

  it("shows a light year as the short version", () => {
    renderWithQueryClient(
      <RecapView
        meta={META}
        recap={recapFixture({ light: true, posts: 1, comments: 2, waves: 0, topPosts: [], supporters: [] })}
        rewards={null}
        isOwner={false}
      />
    );
    // a visitor reads the third-person wording
    expect(screen.getByText("recap.light-title-visitor")).toBeTruthy();
    expect(screen.queryByText("recap.people-title-visitor")).toBeNull();
    expect(screen.queryByText("recap.light-next")).toBeNull();
  });
});

describe("recap unavailable", () => {
  it.each([
    ["hidden", "recap.hidden-title"],
    ["not_eligible", "recap.not-eligible-title"],
    ["too_few_posts", "recap.too-few-posts-title"],
    ["not_found", "recap.not-found-title"]
  ] as const)("renders a notice for %s", (reason, key) => {
    renderWithQueryClient(<RecapUnavailable reason={reason} name="demo.user" year={2026} />);
    expect(screen.getByText(key)).toBeTruthy();
  });
});

describe("recap story", () => {
  it("goes on with a tap on the right, back on the left, and stops at the last screen", () => {
    const onClose = vi.fn();
    renderWithQueryClient(
      <RecapStory
        label="story"
        onClose={onClose}
        screens={[<div key="a">screen-a</div>, <div key="b">screen-b</div>]}
      />
    );
    expect(screen.getByText("screen-a")).toBeTruthy();
    fireEvent.click(screen.getByTestId("recap-story-next"));
    expect(screen.getByText("screen-b")).toBeTruthy();
    fireEvent.click(screen.getByTestId("recap-story-next"));
    expect(screen.getByText("screen-b")).toBeTruthy();
    fireEvent.click(screen.getByTestId("recap-story-prev"));
    expect(screen.getByText("screen-a")).toBeTruthy();
    fireEvent.click(screen.getByTestId("recap-story-prev"));
    expect(screen.getByText("screen-a")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("recap story taps", () => {
  it("turns the page on a tap in the right third, but not on a tap on a link", () => {
    renderWithQueryClient(
      <RecapStory
        label="story"
        onClose={() => undefined}
        screens={[
          <div key="a">
            screen-a <a href="#x">a-link</a>
          </div>,
          <div key="b">screen-b</div>
        ]}
      />
    );
    const area = screen.getByTestId("recap-story-screen");
    area.getBoundingClientRect = () => ({ left: 0, width: 300, top: 0, height: 600 }) as DOMRect;
    fireEvent.click(screen.getByText("a-link"), { clientX: 290 });
    expect(screen.getByText("screen-a", { exact: false })).toBeTruthy();
    fireEvent.click(area, { clientX: 290 });
    expect(screen.getByText("screen-b")).toBeTruthy();
    fireEvent.click(area, { clientX: 10 });
    expect(screen.getByText("screen-a", { exact: false })).toBeTruthy();
  });
});

describe("recap page owner data", () => {
  it("drops the owner's rewards when another tab logs out", async () => {
    ownerRecap.mockResolvedValue({ meta: META, recap: recapFixture(), rewards: REWARDS, hidden: false });
    publicRecap.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    renderWithQueryClient(<AccountRecapPage username="demo.user" year={2026} years={[2026, 2025]} />);
    await waitFor(() => expect(screen.getByText("recap.rewards-title")).toBeTruthy());
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "ecency_active_user", newValue: null }));
    });
    // the visitor's public recap takes its place, and the owner's is not fetched again
    await waitFor(() => expect(publicRecap).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("61,400")).toBeTruthy());
    expect(screen.queryByText("recap.rewards-title")).toBeNull();
    expect(ownerRecap).toHaveBeenCalledTimes(1);
  });
});

describe("recap page owner states", () => {
  it("offers the owner a retry, not the public 'hidden' notice, when the owner read fails", async () => {
    ownerRecap.mockReset();
    publicRecap.mockReset();
    ownerRecap.mockRejectedValue(new Error("down"));
    publicRecap.mockResolvedValue({ status: "unavailable", reason: "hidden" });
    renderWithQueryClient(<AccountRecapPage username="demo.user" year={2026} years={[2026]} />);
    await waitFor(() => expect(screen.getByText("recap.error-title")).toBeTruthy(), { timeout: 4000 });
    expect(screen.queryByText("recap.hidden-title")).toBeNull();
    expect(publicRecap).not.toHaveBeenCalled();
  });

  it.each(["not_eligible", "not_found"])("tells the owner that the year holds nothing to recap (%s)", async (reason) => {
    ownerRecap.mockReset();
    ownerRecap.mockRejectedValue(Object.assign(new Error("404"), { status: 404, reason }));
    renderWithQueryClient(<AccountRecapPage username="demo.user" year={2026} years={[2026]} />);
    await waitFor(() => expect(screen.getByText("recap.not-eligible-title")).toBeTruthy());
    expect(screen.getByText("recap.not-eligible-text")).toBeTruthy();
    expect(screen.queryByText("recap.error-title")).toBeNull();
    // An answer, not a failure: it is not asked for again.
    expect(ownerRecap).toHaveBeenCalledTimes(1);
  });

  it("names the next recap, not a year that is over", async () => {
    const { latestRecapYear } = await import("@/features/recap/season");
    const t = vi.mocked(i18next.t).mockClear();
    renderWithQueryClient(<RecapUnavailable reason="not_eligible" name="demo.user" year={2021} isOwner={true} />);
    expect(t).toHaveBeenCalledWith("recap.not-eligible-text", expect.objectContaining({ next: latestRecapYear() + 1 }));
  });

  it("does not tell a visitor to post for somebody else's recap", async () => {
    publicRecap.mockReset();
    publicRecap.mockResolvedValue({ status: "unavailable", reason: "not_eligible" });
    renderWithQueryClient(<AccountRecapPage username="somebody" year={2026} years={[2026]} />);
    await waitFor(() => expect(screen.getByText("recap.not-eligible-title")).toBeTruthy());
    expect(screen.getByText("recap.not-eligible-visitor-text")).toBeTruthy();
    expect(screen.queryByText("recap.not-eligible-text")).toBeNull();
  });

  it("gives the owner view back when the other tab signs in as the owner again", async () => {
    ownerRecap.mockReset();
    ownerRecap.mockResolvedValue({ meta: META, recap: recapFixture(), rewards: REWARDS, hidden: false });
    publicRecap.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    renderWithQueryClient(<AccountRecapPage username="demo.user" year={2026} years={[2026]} />);
    await waitFor(() => expect(screen.getByText("recap.rewards-title")).toBeTruthy());
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "ecency_active_user", newValue: '"alt.account"' }));
    });
    await waitFor(() => expect(screen.queryByText("recap.rewards-title")).toBeNull());
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "ecency_active_user", newValue: '"demo.user"' }));
    });
    await waitFor(() => expect(screen.getByText("recap.rewards-title")).toBeTruthy());
  });
});

describe("recap page session in this tab", () => {
  it("gives the owner view back when this tab signs in as the owner again", async () => {
    ownerRecap.mockReset();
    ownerRecap.mockResolvedValue({ meta: META, recap: recapFixture(), rewards: REWARDS, hidden: false });
    publicRecap.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    const view = renderWithQueryClient(<AccountRecapPage username="demo.user" year={2026} years={[2026]} />);
    await waitFor(() => expect(screen.getByText("recap.rewards-title")).toBeTruthy());
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "ecency_active_user", newValue: '"alt.account"' }));
    });
    await waitFor(() => expect(screen.queryByText("recap.rewards-title")).toBeNull());
    activeAccount.activeUser = { username: "alt.account" };
    view.rerender(<AccountRecapPage username="demo.user" year={2026} years={[2026]} />);
    activeAccount.activeUser = { username: "demo.user" };
    view.rerender(<AccountRecapPage username="demo.user" year={2026} years={[2026]} />);
    await waitFor(() => expect(screen.getByText("recap.rewards-title")).toBeTruthy());
  });
});

describe("recap review round", () => {
  it("does not treat this tab as the owner when the shared session already changed", async () => {
    ownerRecap.mockReset();
    ownerRecap.mockResolvedValue({ meta: META, recap: recapFixture(), rewards: REWARDS, hidden: false });
    publicRecap.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    localStorage.setItem("ecency_active_user", JSON.stringify("alt.account"));
    try {
      renderWithQueryClient(<AccountRecapPage username="demo.user" year={2026} years={[2026]} />);
      await waitFor(() => expect(screen.getByText("61,400")).toBeTruthy());
      expect(screen.queryByText("recap.rewards-title")).toBeNull();
      expect(ownerRecap).not.toHaveBeenCalled();
    } finally {
      localStorage.removeItem("ecency_active_user");
    }
  });

  it("stays on a screen that exists when the story loses one", () => {
    const view = renderWithQueryClient(
      <RecapStory label="s" onClose={() => undefined} screens={[<div key="a">s-a</div>, <div key="b">s-b</div>, <div key="c">s-c</div>]} />
    );
    fireEvent.click(screen.getByTestId("recap-story-next"));
    fireEvent.click(screen.getByTestId("recap-story-next"));
    expect(screen.getByText("s-c")).toBeTruthy();
    view.rerender(<RecapStory label="s" onClose={() => undefined} screens={[<div key="a">s-a</div>, <div key="b">s-b</div>]} />);
    expect(screen.getByText("s-b")).toBeTruthy();
  });

  it("tells a visitor the persona in the third person", () => {
    renderWithQueryClient(<RecapView meta={META} recap={recapFixture()} rewards={null} isOwner={false} />);
    expect(screen.getByText("recap.persona-builder-text-visitor")).toBeTruthy();
    expect(screen.queryByText("recap.persona-builder-text")).toBeNull();
  });

  it("reads /@name/recap as the account name", async () => {
    const { default: RecapTabPage } = await import("@/app/(dynamicPages)/profile/[username]/recap/page");
    const element = (await RecapTabPage({ params: Promise.resolve({ username: "@Demo.User" }) })) as React.ReactElement<{ username: string }>;
    expect(element.props.username).toBe("demo.user");
  });

  it("offers the year chips from the account's or community's creation year", async () => {
    const { latestRecapYear, recapYears } = await import("@/features/recap/season");
    const since = (from: number) => recapYears().filter((y) => y >= from);
    type Years = React.ReactElement<{ years: number[] }>;
    const { default: RecapTabPage } = await import("@/app/(dynamicPages)/profile/[username]/recap/page");
    const tab = (await RecapTabPage({ params: Promise.resolve({ username: "%40demo.user" }) })) as Years;
    expect(tab.props.years).toEqual(since(2023));
    const { default: RecapYearPage } = await import("@/app/(dynamicPages)/profile/[username]/recap/[year]/page");
    const year = (await RecapYearPage({
      params: Promise.resolve({ username: "%40demo.user", year: String(latestRecapYear()) })
    })) as Years;
    expect(year.props.years).toEqual(since(2023));
    const { default: CommunityRecapPage } = await import("@/app/(dynamicPages)/community/[community]/recap/page");
    const community = (await CommunityRecapPage({ params: Promise.resolve({ community: "hive-100009" }) })) as Years;
    expect(community.props.years).toEqual(since(2022));
    // an account the lookup did not find: every year
    const unknown = (await RecapTabPage({ params: Promise.resolve({ username: "%40nobody" }) })) as Years;
    expect(unknown.props.years).toEqual(recapYears());
  });
});

describe("Hive's first year", () => {
  const community = (year: number) => ({
    community: "hive-100003", year, posts: 40, comments: 9, activeAuthors: 5, firstTimeAuthors: 5,
    commenters: 3, busiestMonth: 4, months: [0, 0, 10, 30, 0, 0, 0, 0, 0, 0, 0, 0],
    topPosts: [], topAuthors: [], mostReplies: []
  });

  it("notes that 2020 started on 20 March, on an account recap", () => {
    renderWithQueryClient(
      <RecapView meta={{ ...META, year: 2020, final: true }} recap={recapFixture({ year: 2020 })} rewards={null} isOwner={false} />
    );
    expect(screen.getByText("recap.hive-first-year")).toBeTruthy();
  });

  it("adds no note to a later year", () => {
    renderWithQueryClient(
      <RecapView meta={{ ...META, year: 2021, final: true }} recap={recapFixture({ year: 2021 })} rewards={null} isOwner={false} />
    );
    expect(screen.queryByText("recap.hive-first-year")).toBeNull();
  });

  it("notes it on a community recap too, and only for 2020", async () => {
    communityRecap.mockImplementation(async (year: number) => ({
      status: "ok", meta: { ...META, year, final: true }, recap: community(year)
    }));
    renderWithQueryClient(<CommunityRecap community="hive-100003" years={[2021, 2020]} />);
    await waitFor(() => expect(screen.getByText("recap.community-title")).toBeTruthy());
    expect(screen.queryByText("recap.hive-first-year")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "2020" }));
    await waitFor(() => expect(screen.getByText("recap.hive-first-year")).toBeTruthy());
  });
});

describe("community recap states", () => {
  it.each([
    ["too_few_posts", "recap.too-few-posts-title"],
    ["not_eligible", "recap.community-none-title"],
    ["not_found", "recap.community-none-title"]
  ] as const)("speaks about the community for %s", async (reason, key) => {
    communityRecap.mockResolvedValue({ status: "unavailable", reason, posts: 6 });
    renderWithQueryClient(<CommunityRecap community="hive-100001" years={[2026]} />);
    await waitFor(() => expect(screen.getByText(key)).toBeTruthy());
  });

  it("offers a retry when the community recap cannot be read", async () => {
    communityRecap.mockRejectedValue(new Error("down"));
    renderWithQueryClient(<CommunityRecap community="hive-100002" years={[2026]} />);
    await waitFor(() => expect(screen.getByText("recap.retry")).toBeTruthy());
  });
});

describe("recap banner", () => {
  it("is dismissed for the account that closed it, not for others in the browser", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
    publicRecap.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    try {
      const view = renderWithQueryClient(<RecapBanner />);
      await waitFor(() => expect(screen.getByText("recap.banner-open")).toBeTruthy());
      fireEvent.click(screen.getByLabelText("recap.banner-dismiss"));
      expect(screen.queryByText("recap.banner-open")).toBeNull();
      view.unmount();
      activeAccount.activeUser = { username: "other.user" };
      renderWithQueryClient(<RecapBanner />);
      await waitFor(() => expect(screen.getByText("recap.banner-open")).toBeTruthy());
    } finally {
      activeAccount.activeUser = { username: "demo.user" };
      vi.useRealTimers();
    }
  });
});

describe("recap hide switch", () => {
  it("sends the year and the new value, then shows the saved state", async () => {
    setVisibility.mockResolvedValue({ hidden: true });
    renderWithQueryClient(<RecapHideSwitch username="demo.user" year={2026} hidden={false} />);
    const toggle = screen.getByRole("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    await waitFor(() => expect(setVisibility).toHaveBeenCalledWith("CODE", 2026, true));
    await waitFor(() => expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false"));
  });

  it("leaves the switch as it was and shows an error when saving fails", async () => {
    setVisibility.mockRejectedValue(new Error("nope"));
    renderWithQueryClient(<RecapHideSwitch username="demo.user" year={2026} hidden={false} />);
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(screen.getByText("recap.hide-failed")).toBeTruthy());
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
  });
});

describe("publish as post", () => {
  it("builds a post with the year's figures and tags, without rewards", () => {
    const post = buildRecapPost(recapFixture(), "https://ecency.com");
    expect(post.title).toBe("recap.post-title");
    // i18n is mocked to the key: the figures travel as interpolation values
    expect(post.body).toContain("recap.post-words");
    expect(post.body).toContain("recap.post-streak");
    expect(post.body).toContain("@maple.writes");
    expect(post.body).toContain("https://ecency.com/@demo.user/recap/2026");
    // the share card leads the post
    expect(post.body.startsWith("![recap.card-alt](https://ecency.com/recap-card/demo.user/2026/feed.png)")).toBe(true);
    expect(post.body).not.toMatch(/HP|HBD|Points/);
    expect(post.tags[0]).toBe("recap");
    expect(post.tags).toContain("ecency");
  });

  it("makes the card the post's thumbnail, also for a dotted account name", async () => {
    const { extractMetaData } = await vi.importActual<typeof import("@/utils/posting")>("@/utils/posting");
    for (const account of ["demo.user", "my.png"]) {
      const post = buildRecapPost(recapFixture({ account }), "https://ecency.com");
      expect(extractMetaData(post.body).image?.[0], account).toBe(`https://ecency.com/recap-card/${account}/2026/feed.png`);
    }
  });

  it("escapes brackets in the top post title and links it absolutely", () => {
    const recap = recapFixture();
    recap.topPosts[0].title = "My [best] post";
    const post = buildRecapPost(recap, "https://ecency.com");
    expect(post.body).toContain("[My \\[best\\] post](https://ecency.com/@demo.user/workshop)");
  });
});

describe("recap season", async () => {
  const { isRecapSeason, isRecapYear, latestRecapYear, recapYears, recapYearsSince } = await import(
    "@/features/recap/season"
  );
  const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

  it("opens a year's recap on 15 December and keeps it latest until the next one", () => {
    expect(latestRecapYear(at("2026-12-14"))).toBe(2025);
    expect(latestRecapYear(at("2026-12-15"))).toBe(2026);
    expect(latestRecapYear(at("2027-06-01"))).toBe(2026);
    expect(recapYears(at("2027-01-05"))).toEqual([2026, 2025, 2024, 2023, 2022, 2021, 2020]);
    expect(isRecapYear(2026, at("2026-12-14"))).toBe(false);
  });

  it("goes back to 2020, Hive's first year, and no further", () => {
    const now = at("2027-01-05");
    expect(recapYears(now).at(-1)).toBe(2020);
    expect(isRecapYear(2020, now)).toBe(true);
    expect(isRecapYear(2019, now)).toBe(false);
  });

  it("offers only the years since an account or community was created", () => {
    const now = at("2026-12-20");
    expect(recapYearsSince("2025-06-01T10:00:00", now)).toEqual([2026, 2025]);
    expect(recapYearsSince("2026-03-01T10:00:00", now)).toEqual([2026]);
    expect(recapYearsSince("2017-05-06T10:00:00", now)).toEqual(recapYears(now));
    // unknown or unreadable creation date: every year, as before
    expect(recapYearsSince(undefined, now)).toEqual(recapYears(now));
    expect(recapYearsSince("not a date", now)).toEqual(recapYears(now));
    expect(recapYearsSince("2026-99-99T00:00:00", now)).toEqual(recapYears(now));
    // Hive dates carry no time zone: the year is the written one, whatever the server's zone
    const tz = process.env.TZ;
    try {
      for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
        process.env.TZ = zone;
        expect(recapYearsSince("2026-01-01T00:30:00", now), zone).toEqual([2026]);
        expect(recapYearsSince("2025-12-31T23:30:00", now), zone).toEqual([2026, 2025]);
        // a community's created_at is written with a space
        expect(recapYearsSince("2026-01-01 00:30:00", now), zone).toEqual([2026]);
      }
    } finally {
      process.env.TZ = tz;
    }
    // created after the latest recap year: never an empty list
    expect(recapYearsSince("2027-01-03T10:00:00", at("2027-01-05"))).toEqual([2026]);
  });

  it("shows the banner from the opening to 15 January", () => {
    expect(isRecapSeason(at("2026-12-14"))).toBe(false);
    expect(isRecapSeason(at("2026-12-15"))).toBe(true);
    expect(isRecapSeason(at("2027-01-15"))).toBe(true);
    expect(isRecapSeason(at("2027-01-16"))).toBe(false);
  });
});
