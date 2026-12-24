import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createTestQueryClient, renderWithQueryClient } from "@/specs/test-utils";
import { META, recapFixture } from "./fixtures";

const publicRecap = vi.fn();
const communityRecap = vi.fn();
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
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
  getAccountFullQueryOptions: (username: string) => ({
    queryKey: ["banner-spec", "account", username],
    queryFn: async () => ({ name: username })
  })
}));
const session = { activeUser: { username: "demo.user" } as { username: string } | null };
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => session }));
let pathname = "/@demo.user";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

// The layouts' other parts, named so their order can be read off the page.
vi.mock("@/core/react-query", () => ({
  prefetchQuery: async (options: { queryFn: () => unknown }) => options.queryFn()
}));
vi.mock("@/core/caches", () => ({
  getCommunityCache: (community: string) => ({
    queryKey: ["banner-spec", "community", community],
    queryFn: async () => ({ name: community })
  })
}));
vi.mock("@/utils/server-app-base", () => ({ getServerAppBase: async () => "https://ecency.com" }));
vi.mock("@/features/structured-data", () => ({
  JsonLd: () => null,
  buildProfileJsonLd: () => ({}),
  buildCommunityJsonLd: () => ({})
}));
vi.mock("@/features/shared/feedback", () => ({ Feedback: () => null }));
vi.mock("@/features/shared/navbar", () => ({ Navbar: () => null }));
vi.mock("@/features/shared/scroll-to-top", () => ({ ScrollToTop: () => null }));
vi.mock("@/features/shared/theme", () => ({ Theme: () => null }));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components", () => ({
  ProfileCard: () => null,
  ProfileMenu: () => <div>profile-menu</div>,
  ProfileSearch: () => <div>profile-search</div>
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components/profile-card/profile-card-loading", () => ({
  ProfileCardLoading: () => null
}));
vi.mock("@/app/(dynamicPages)/community/[community]/_components", () => ({
  CommunityCard: () => null,
  CommunityMenu: () => <div>community-menu</div>,
  CommunityCover: () => <div>community-cover</div>
}));

import { CommunityRecapBanner, ProfileRecapBanner, RecapBanner } from "@/features/recap/recap-banner";
import ProfileLayout from "@/app/(dynamicPages)/profile/[username]/layout";
import CommunityPageLayout from "@/app/(dynamicPages)/community/[community]/layout";

const OPEN = "recap.banner-open";
const COMMUNITY_OPEN = "recap.community-banner-open";
const COMMUNITY_OK = { status: "ok", meta: META, recap: { community: "hive-100009", year: 2026 } };

/** Lets the queries answer, so "not shown" is read after the answer rather than before it. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const linkOf = (label: string) => screen.getByText(label).closest("a")!.getAttribute("href");

function follows(first: HTMLElement, second: HTMLElement): boolean {
  return !!(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T10:00:00Z"));
  localStorage.clear();
  session.activeUser = { username: "demo.user" };
  pathname = "/@demo.user";
  publicRecap.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
  communityRecap.mockClear();
  communityRecap.mockResolvedValue(COMMUNITY_OK);
});
afterEach(() => vi.useRealTimers());

describe("recap banner on a profile", () => {
  it("shows on the reader's own profile and opens their recap", async () => {
    renderWithQueryClient(<ProfileRecapBanner username="demo.user" />);
    await waitFor(() => expect(screen.getByText(OPEN)).toBeTruthy());
    expect(linkOf(OPEN)).toBe("/@demo.user/recap/2026");
  });

  it("does not show on someone else's profile or when signed out", async () => {
    const other = renderWithQueryClient(<ProfileRecapBanner username="other.user" />);
    await settle();
    expect(screen.queryByText(OPEN)).toBeNull();
    other.unmount();
    session.activeUser = null;
    renderWithQueryClient(<ProfileRecapBanner username="demo.user" />);
    await settle();
    expect(screen.queryByText(OPEN)).toBeNull();
  });

  it.each([
    ["profile", "feed", () => <ProfileRecapBanner username="demo.user" />, () => <RecapBanner />],
    ["feed", "profile", () => <RecapBanner />, () => <ProfileRecapBanner username="demo.user" />]
  ] as const)("closed on the %s, stays closed on the %s", async (_from, _to, first, second) => {
    const view = renderWithQueryClient(first());
    await waitFor(() => expect(screen.getByText(OPEN)).toBeTruthy());
    fireEvent.click(screen.getByLabelText("recap.banner-dismiss"));
    expect(screen.queryByText(OPEN)).toBeNull();
    view.unmount();
    renderWithQueryClient(second());
    await settle();
    expect(screen.queryByText(OPEN)).toBeNull();
  });

  // the Communities tab pulls its sort button up into the tabs row, where the banner would be
  it.each(["/@demo.user/recap", "/@demo.user/recap/2025", "/@demo.user/communities"])("is left out on %s", async (path) => {
    pathname = path;
    renderWithQueryClient(<ProfileRecapBanner username="demo.user" />);
    await settle();
    expect(screen.queryByText(OPEN)).toBeNull();
  });

  it("sits between the tabs and the search box, which is joined to the list", async () => {
    renderWithQueryClient(
      await ProfileLayout({ children: <div>list</div>, params: Promise.resolve({ username: "%40demo.user" }) })
    );
    await waitFor(() => expect(screen.getByText(OPEN)).toBeTruthy());
    expect(follows(screen.getByText("profile-menu"), screen.getByText(OPEN))).toBe(true);
    expect(follows(screen.getByText(OPEN), screen.getByText("profile-search"))).toBe(true);
  });
});

describe("recap banner on a community", () => {
  beforeEach(() => {
    pathname = "/created/hive-100009";
  });

  it("shows for a community with a recap and opens it", async () => {
    renderWithQueryClient(<CommunityRecapBanner community="hive-100009" />);
    await waitFor(() => expect(screen.getByText(COMMUNITY_OPEN)).toBeTruthy());
    expect(linkOf(COMMUNITY_OPEN)).toBe("/recap/hive-100009");
    expect(communityRecap).toHaveBeenCalledWith(2026, "hive-100009");
  });

  it("does not show for a community without a recap", async () => {
    communityRecap.mockResolvedValue({ status: "unavailable", reason: "too_few_posts", posts: 3 });
    renderWithQueryClient(<CommunityRecapBanner community="hive-100009" />);
    await waitFor(() => expect(communityRecap).toHaveBeenCalled());
    await settle();
    expect(screen.queryByText(COMMUNITY_OPEN)).toBeNull();
  });

  it("asks for nothing and shows nothing to a signed-out reader", async () => {
    session.activeUser = null;
    renderWithQueryClient(<CommunityRecapBanner community="hive-100009" />);
    await settle();
    expect(screen.queryByText(COMMUNITY_OPEN)).toBeNull();
    expect(communityRecap).not.toHaveBeenCalled();
  });

  it("closes for that community and account only", async () => {
    const first = renderWithQueryClient(<CommunityRecapBanner community="hive-100009" />);
    await waitFor(() => expect(screen.getByText(COMMUNITY_OPEN)).toBeTruthy());
    fireEvent.click(screen.getByLabelText("recap.banner-dismiss"));
    expect(screen.queryByText(COMMUNITY_OPEN)).toBeNull();
    first.unmount();

    const again = renderWithQueryClient(<CommunityRecapBanner community="hive-100009" />);
    await settle();
    expect(screen.queryByText(COMMUNITY_OPEN)).toBeNull();
    again.unmount();

    const other = renderWithQueryClient(<CommunityRecapBanner community="hive-200001" />);
    await waitFor(() => expect(screen.getByText(COMMUNITY_OPEN)).toBeTruthy());
    other.unmount();

    const own = renderWithQueryClient(<RecapBanner />);
    await waitFor(() => expect(screen.getByText(OPEN)).toBeTruthy());
    own.unmount();

    session.activeUser = { username: "other.user" };
    renderWithQueryClient(<CommunityRecapBanner community="hive-100009" />);
    await waitFor(() => expect(screen.getByText(COMMUNITY_OPEN)).toBeTruthy());
  });

  it("asks for nothing when the reader moves on to a community whose banner they closed", async () => {
    localStorage.setItem("ecency_recap_banner_closed_demo.user_hive-200001", "2026");
    const client = createTestQueryClient();
    const at = (community: string) => (
      <QueryClientProvider client={client}>
        <CommunityRecapBanner community={community} />
      </QueryClientProvider>
    );
    const view = render(at("hive-100009"));
    await waitFor(() => expect(screen.getByText(COMMUNITY_OPEN)).toBeTruthy());
    view.rerender(at("hive-200001"));
    await settle();
    expect(screen.queryByText(COMMUNITY_OPEN)).toBeNull();
    expect(communityRecap.mock.calls).toEqual([[2026, "hive-100009"]]);
  });

  it("is left out on the community's Recap tab", async () => {
    pathname = "/recap/hive-100009";
    renderWithQueryClient(<CommunityRecapBanner community="hive-100009" />);
    await settle();
    expect(screen.queryByText(COMMUNITY_OPEN)).toBeNull();
  });

  it("is left out after the season", async () => {
    vi.setSystemTime(new Date("2027-01-16T00:00:00Z"));
    renderWithQueryClient(<CommunityRecapBanner community="hive-100009" />);
    await settle();
    expect(screen.queryByText(COMMUNITY_OPEN)).toBeNull();
  });

  it("sits under the cover, above the posts", async () => {
    renderWithQueryClient(
      await CommunityPageLayout({
        children: <div>community-posts</div>,
        params: Promise.resolve({ community: "hive-100009" })
      })
    );
    await waitFor(() => expect(screen.getByText(COMMUNITY_OPEN)).toBeTruthy());
    expect(follows(screen.getByText("community-cover"), screen.getByText(COMMUNITY_OPEN))).toBe(true);
    expect(follows(screen.getByText(COMMUNITY_OPEN), screen.getByText("community-posts"))).toBe(true);
  });
});
