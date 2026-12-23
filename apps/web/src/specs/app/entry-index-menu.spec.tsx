import "@testing-library/jest-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useEffect, useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { useActiveAccount } from "@/core/hooks/use-active-account";

// Route state is driven by the catch-all [...sections] segments. Tests mutate
// `mockSections` before rendering to simulate Following / Communities / Global.
let mockSections: string[] = [];
let mockQuery = "";
const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useParams: () => ({ sections: mockSections }),
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/" + mockSections.join("/"),
  useSearchParams: () => new URLSearchParams(mockQuery)
}));

import { EntryIndexMenu } from "@/app/_components/entry-index-menu";

const mockedUseActiveAccount = vi.mocked(useActiveAccount);

function setLoggedIn(loggedIn: boolean) {
  mockedUseActiveAccount.mockReturnValue({
    activeUser: loggedIn ? ({ username: "alice" } as never) : null,
    username: loggedIn ? "alice" : null,
    account: null,
    isLoading: false,
    isPending: false,
    isError: false,
    isSuccess: loggedIn,
    error: null,
    refetch: vi.fn()
  } as ReturnType<typeof useActiveAccount>);
}

// i18next is globally mocked to echo the key, so labels are the i18n keys.
const SOURCE = {
  following: "entry-filter.filter-feed-friends",
  communities: "entry-filter.filter-feed-subscriptions",
  global: "entry-filter.filter-global"
};
const SORT = {
  trending: "entry-filter.filter-trending",
  hot: "entry-filter.filter-hot",
  created: "entry-filter.filter-created",
  payout: "g.payout"
};

describe("EntryIndexMenu — Source × Sort filter bar", () => {
  beforeEach(() => {
    mockSections = [];
    mockQuery = "";
    mockPush.mockClear();
    setLoggedIn(false);
  });

  it("hides the source group for logged-out users and shows only sorts", () => {
    render(<EntryIndexMenu />);

    expect(screen.queryByRole("link", { name: SOURCE.following })).toBeNull();
    expect(screen.queryByRole("link", { name: SOURCE.communities })).toBeNull();

    expect(screen.getByRole("link", { name: SORT.trending }).getAttribute("href")).toBe(
      "/trending"
    );
    expect(screen.getByRole("link", { name: SORT.hot }).getAttribute("href")).toBe("/hot");
    expect(screen.getByRole("link", { name: SORT.created }).getAttribute("href")).toBe("/created");
    // The payout label uses the existing singular translation.
    expect(screen.getByRole("link", { name: SORT.payout }).getAttribute("href")).toBe("/payout");
  });

  it("shows Following, Communities and Global as sources once logged in", () => {
    setLoggedIn(true);
    mockSections = ["hot"];
    render(<EntryIndexMenu />);

    expect(screen.getByRole("link", { name: SOURCE.following }).getAttribute("href")).toBe(
      "/@alice/feed"
    );
    expect(screen.getByRole("link", { name: SOURCE.communities }).getAttribute("href")).toBe(
      "/hot/my"
    );
    const global = screen.getByRole("link", { name: SOURCE.global });
    expect(global.getAttribute("href")).toBe("/hot");
    expect(global.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: SORT.hot }).getAttribute("aria-current")).toBe("page");
  });

  it("keeps the active sort when switching into Communities", () => {
    setLoggedIn(true);
    mockSections = ["trending", "my"];
    render(<EntryIndexMenu />);

    expect(
      screen.getByRole("link", { name: SOURCE.communities }).getAttribute("aria-current")
    ).toBe("page");
    // Sort links preserve the /my community context.
    expect(screen.getByRole("link", { name: SORT.trending }).getAttribute("href")).toBe(
      "/trending/my"
    );
    expect(screen.getByRole("link", { name: SORT.payout }).getAttribute("href")).toBe("/payout/my");
    // Global drops the tag, keeping the current sort.
    expect(screen.getByRole("link", { name: SOURCE.global }).getAttribute("href")).toBe(
      "/trending"
    );
  });

  it("hides sorts and shows the reblog toggle on the Following feed", () => {
    setLoggedIn(true);
    mockSections = ["feed", "@alice"];
    render(<EntryIndexMenu />);

    expect(screen.queryByRole("link", { name: SORT.trending })).toBeNull();
    expect(screen.queryByRole("link", { name: SORT.payout })).toBeNull();

    expect(screen.getByRole("link", { name: SOURCE.following }).getAttribute("aria-current")).toBe(
      "page"
    );
    expect(screen.getByRole("switch", { name: "entry-filter.show-reblogs" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
  });

  it("does not strand logged-out visitors on a feed URL — sorts stay as an escape", () => {
    // Logged-out visit to /@bob/feed (rewritten to sections ["feed","@bob"]).
    mockSections = ["feed", "@bob"];
    render(<EntryIndexMenu />);

    // Not treated as the personal Following feed, so the sort tabs remain
    // navigable instead of collapsing to a lone reblog toggle.
    expect(screen.getByRole("link", { name: SORT.hot }).getAttribute("href")).toBe("/hot");
    expect(screen.getByRole("link", { name: SORT.trending }).getAttribute("href")).toBe(
      "/trending"
    );
    expect(screen.queryByRole("switch", { name: "entry-filter.show-reblogs" })).toBeNull();
  });

  it("excludes reblogs without dropping unrelated query parameters", () => {
    setLoggedIn(true);
    mockSections = ["feed", "@alice"];
    mockQuery = "view=compact&test=a%26b";
    render(<EntryIndexMenu />);
    fireEvent.click(screen.getByRole("switch", { name: "entry-filter.show-reblogs" }));
    expect(mockPush).toHaveBeenCalledWith("/feed/@alice?view=compact&test=a%26b&no-reblog=true");
  });

  it("reflects a bookmarked exclusion and only removes that filter when enabled", () => {
    setLoggedIn(true);
    mockSections = ["feed", "@alice"];
    mockQuery = "no-reblog=true&view=compact";
    render(<EntryIndexMenu />);
    const toggle = screen.getByRole("switch", { name: "entry-filter.show-reblogs" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    expect(mockPush).toHaveBeenCalledWith("/feed/@alice?view=compact");
  });

  it("does not leave a trailing question mark after enabling reblogs", () => {
    setLoggedIn(true);
    mockSections = ["feed", "@alice"];
    mockQuery = "no-reblog=true";
    render(<EntryIndexMenu />);
    fireEvent.click(screen.getByRole("switch", { name: "entry-filter.show-reblogs" }));
    expect(mockPush).toHaveBeenCalledWith("/feed/@alice");
  });

  it.each([
    ["muted", "entry-filter.filter-muted"],
    ["promoted", "entry-filter.filter-promoted"],
    ["payout", "g.payout"]
  ])("marks %s as active in desktop tabs and the mobile trigger", (filter, label) => {
    mockSections = [filter];
    render(<EntryIndexMenu />);

    // The closed mobile trigger must still
    // reflect it rather than falling back to the generic "Sort by" label.
    expect(screen.getByRole("button", { name: label })).toBeTruthy();
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("aria-current", "page");
  });

  it("shows a hashtag chip, leaves Global unselected and keeps the tag on sorts", () => {
    setLoggedIn(true);
    mockSections = ["trending", "photography"];
    render(<EntryIndexMenu />);

    // Active hashtag is its own selected source chip...
    const chip = screen.getByRole("link", { name: "#photography" });
    expect(chip.getAttribute("aria-current")).toBe("page");
    // ...so Global must NOT read as selected.
    expect(
      screen.getByRole("link", { name: SOURCE.global }).getAttribute("aria-current")
    ).toBeNull();
    expect(screen.getByRole("link", { name: SOURCE.global }).getAttribute("href")).toBe(
      "/trending"
    );

    // Sort tabs stay and preserve the hashtag.
    expect(screen.getByRole("link", { name: SORT.hot }).getAttribute("href")).toBe(
      "/hot/photography"
    );
    expect(screen.getByRole("link", { name: SORT.payout }).getAttribute("href")).toBe(
      "/payout/photography"
    );
  });

  it("shows the hashtag chip and Global even for logged-out visitors", () => {
    mockSections = ["hot", "photography"];
    render(<EntryIndexMenu />);

    expect(screen.getByRole("link", { name: "#photography" }).getAttribute("aria-current")).toBe(
      "page"
    );
    // Logged-out users can clear the tag via Global, but get no Following/Communities.
    expect(screen.getByRole("link", { name: SOURCE.global }).getAttribute("href")).toBe("/hot");
    expect(screen.queryByRole("link", { name: SOURCE.following })).toBeNull();
    expect(screen.queryByRole("link", { name: SOURCE.communities })).toBeNull();
  });

  it("exposes Muted and Promoted directly without a More filters menu", () => {
    setLoggedIn(true);
    mockSections = ["hot"];
    render(<EntryIndexMenu />);

    expect(screen.queryByRole("button", { name: "entry-filter.more-filters" })).toBeNull();

    expect(
      screen.getByRole("link", { name: "entry-filter.filter-muted" }).getAttribute("href")
    ).toBe("/muted");
    expect(
      screen.getByRole("link", { name: "entry-filter.filter-promoted" }).getAttribute("href")
    ).toBe("/promoted");
  });

  it("keeps a signed-in reader on the Communities feed after a reload", () => {
    mockSections = ["created", "my"];
    // ClientInit restores the account in its mount effect, so the first render has none.
    function Page() {
      const [, restored] = useState(false);
      useEffect(() => {
        setLoggedIn(true);
        restored(true);
      }, []);
      return <EntryIndexMenu />;
    }
    render(<Page />);
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: SOURCE.communities })).toHaveAttribute("aria-current", "page");
  });

  it("sends a visitor who is not logged in from there to the global feed", () => {
    mockSections = ["created", "my"];
    render(<EntryIndexMenu />);
    expect(mockPush).toHaveBeenCalledWith("/created");
  });
});
