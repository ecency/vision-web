import { vi } from "vitest";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

let pathname = "/";
let search = "";
let chatUnread: { totalUnread: number; truncated?: boolean } | undefined;
const toggleUiProp = vi.fn();
const useActiveAccount = vi.fn(() => ({ activeUser: { username: "tester" } as { username: string } | null }));

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(search)
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  default: ({ src, alt, ...rest }: any) => <img src={typeof src === "string" ? src : ""} alt={alt} {...rest} />
}));
vi.mock("next/dynamic", () => ({
  // Render the dynamically-imported in-navbar search as a lightweight stub.
  default: () => function MobileSearchStub() {
    return <input data-testid="mobile-search" aria-label="search input" />;
  }
}));
vi.mock("@/api/queries", () => ({ useHydrated: () => true }));
vi.mock("@/core/global-store", () => ({ useGlobalStore: (s: any) => s({ toggleUiProp }) }));
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => useActiveAccount() }));
vi.mock("@/features/chat/mattermost-api", () => ({ useMattermostUnread: () => ({ data: chatUnread }) }));
vi.mock("@/utils", () => ({
  isInAppBrowser: () => false,
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/defaults", () => ({ default: { logo: "/logo.png" } }));
vi.mock("@/features/shared/user-avatar", () => ({
  UserAvatar: ({ username }: { username: string }) => <span data-testid="avatar">{username}</span>
}));
vi.mock("@/features/shared/navbar/navbar-notifications-button", () => ({
  NavbarNotificationsButton: () => <button data-testid="notifications">notifs</button>
}));
vi.mock("@/features/shared/navbar/navbar-main-sidebar", () => ({ NavbarMainSidebar: () => null }));
vi.mock("@/features/shared/navbar/sidebar/navbar-side", () => ({ NavbarSide: () => null }));

import { NavbarMobile } from "@/features/shared/navbar/navbar-mobile";

function renderNav(over: Partial<React.ComponentProps<typeof NavbarMobile>> = {}) {
  const setMainBarExpanded = vi.fn();
  const setExpanded = vi.fn();
  const utils = render(
    <NavbarMobile
      step={2}
      setStepOne={vi.fn()}
      expanded={false}
      setExpanded={setExpanded}
      mainBarExpanded={false}
      setMainBarExpanded={setMainBarExpanded}
      {...over}
    />
  );
  return { setMainBarExpanded, setExpanded, ...utils };
}

describe("NavbarMobile", () => {
  beforeEach(() => {
    pathname = "/";
    search = "";
    chatUnread = undefined;
    vi.clearAllMocks();
    useActiveAccount.mockReturnValue({ activeUser: { username: "tester" } });
  });

  test("renders the brand cluster (menu + logo) and the primary tabs", () => {
    renderNav();
    expect(screen.getByAltText("Ecency")).toBeInTheDocument(); // logo
    expect(screen.getByLabelText("navbar.toggle-menu")).toBeInTheDocument(); // ☰
    expect(screen.getByLabelText("navbar.search")).toBeInTheDocument();
    expect(screen.getByLabelText("navbar.home")).toBeInTheDocument();
    expect(screen.getByLabelText("navbar.waves")).toBeInTheDocument();
    expect(screen.getByLabelText("navbar.chats")).toBeInTheDocument();
    expect(screen.getByLabelText("navbar.post")).toBeInTheDocument(); // compose FAB
    expect(screen.getByTestId("notifications")).toBeInTheDocument();
    expect(screen.getByTestId("avatar")).toBeInTheDocument();
  });

  // It lay on the buttons of the video.
  test.each([
    ["/waves", "source=shorts", false],
    ["/waves", "source=Shorts", false],
    ["/waves", "source=peak.snaps", true],
    ["/waves", "", true],
    ["/search", "source=shorts", true]
  ])("on %s?%s the compose button shows: %s", (path, query, shows) => {
    pathname = path;
    search = query;
    renderNav();
    expect(!!screen.queryByLabelText("navbar.post")).toBe(shows);
  });

  test("marks Home active via aria-current on the hot feed", () => {
    pathname = "/hot";
    renderNav();
    expect(screen.getByLabelText("navbar.home")).toHaveAttribute("aria-current", "page");
    expect(screen.getByLabelText("navbar.chats")).not.toHaveAttribute("aria-current", "page");
  });

  test("tapping search expands an in-navbar search input and can be closed", () => {
    renderNav();
    fireEvent.click(screen.getByLabelText("navbar.search"));
    // search mode: brand/menu replaced by a close control + the search input
    expect(screen.getByLabelText("g.close")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-search")).toBeInTheDocument();
    expect(screen.queryByLabelText("navbar.toggle-menu")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("g.close"));
    expect(screen.getByLabelText("navbar.toggle-menu")).toBeInTheDocument();
  });

  test("keeps Home active across other feed sorts (e.g. /trending)", () => {
    pathname = "/trending";
    renderNav();
    expect(screen.getByLabelText("navbar.home")).toHaveAttribute("aria-current", "page");
  });

  test("marks Chats active via aria-current on the chats route", () => {
    pathname = "/chats";
    renderNav();
    expect(screen.getByLabelText("navbar.chats")).toHaveAttribute("aria-current", "page");
    expect(screen.getByLabelText("navbar.home")).not.toHaveAttribute("aria-current", "page");
  });

  test("hides the compose FAB on chats, where it would cover the composer", () => {
    pathname = "/chats/abc";
    renderNav();
    expect(screen.queryByLabelText("navbar.post")).not.toBeInTheDocument();
  });

  // It lay on the button that publishes.
  test.each([
    ["/submit", false],
    ["/draft/abc", false],
    ["/@alice/my-post/edit-classic", false],
    ["/travel/@alice/my-post/edit-classic", false],
    ["/@alice/edit-classic", true],
    ["/travel/@alice/edit-classic", true],
    ["/@alice/submit", true],
    ["/@alice/my-post", true]
  ])("on %s the compose button shows: %s", (path, shows) => {
    pathname = path;
    renderNav();
    expect(!!screen.queryByLabelText("navbar.post")).toBe(shows);
  });

  test("the menu button opens the browse/governance drawer", () => {
    const { setMainBarExpanded } = renderNav();
    fireEvent.click(screen.getByLabelText("navbar.toggle-menu"));
    expect(setMainBarExpanded).toHaveBeenCalledWith(true);
  });

  test("shows Login (not notifications/avatar) for logged-out users", () => {
    useActiveAccount.mockReturnValue({ activeUser: null });
    renderNav();
    expect(screen.getByText("g.login")).toBeInTheDocument();
    expect(screen.queryByTestId("avatar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("notifications")).not.toBeInTheDocument();
    // Home / Chats / brand stay available to anonymous users
    expect(screen.getByLabelText("navbar.home")).toBeInTheDocument();
    expect(screen.getByAltText("Ecency")).toBeInTheDocument();
  });

  // #2022: the unread badge is drawn over the chat tab's corner, where a user
  // aims when there is a count. It must let the tap through to the link.
  // jsdom applies no CSS, so these pin the classes that do it in a browser.
  test("the mobile chat badge lets a tap through to the chat link", () => {
    chatUnread = { totalUnread: 4 };
    renderNav();
    expect(screen.getByText("4")).toHaveClass("pointer-events-none");
  });

  test("the desktop chat badge lets a click through to the chat link", () => {
    const desktop = readFileSync(
      resolve(__dirname, "../../../features/shared/navbar/navbar-desktop.tsx"),
      "utf8"
    );
    expect(desktop).toContain('className="navbar-chat-badge');
    const scss = readFileSync(
      resolve(__dirname, "../../../features/shared/navbar/_index.scss"),
      "utf8"
    );
    const rule = scss.slice(scss.indexOf(".navbar-chat-badge {"));
    expect(rule.slice(0, rule.indexOf("}"))).toMatch(/@apply[^;]*\bpointer-events-none\b/);
  });
});
