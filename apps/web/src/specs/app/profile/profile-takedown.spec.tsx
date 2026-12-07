import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server.browser";

// #2242: an account on the takedown accounts list has its whole profile page
// taken down, not only its post lists.
vi.mock("../../../../public/dmca/dmca-accounts.json", () => ({
  default: { accounts: ["listed-one", "Mixed-Case"] }
}));

const account = {
  name: "alice",
  reputation: 0,
  post_count: 50,
  profile: { name: "Alice Display", about: "About text", location: "Somewhere" }
};
const prefetchQuery = vi.fn(async () => account);
vi.mock("@/core/react-query", () => ({ prefetchQuery: (...a: unknown[]) => prefetchQuery(...(a as [])) }));
vi.mock("@ecency/sdk", () => ({ getAccountFullQueryOptions: (u: string) => ({ queryKey: ["account", u] }) }));
vi.mock("@/utils/server-app-base", () => ({ getServerAppBase: async () => "https://ecency.com" }));
const i18nReady = { done: false };
vi.mock("i18next", () => ({ default: { t: (k: string) => (i18nReady.done ? k : "NOT-INITIALISED") } }));
const initI18next = vi.fn(async () => {
  i18nReady.done = true;
});
vi.mock("@/features/i18n", () => ({ initI18next: () => initI18next() }));
vi.mock("@/utils", () => ({
  accountReputation: () => 70,
  truncate: (s: string) => s
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components", () => ({
  ProfileCard: () => <div data-x="card">card Alice Display</div>,
  ProfileMenu: () => <div data-x="menu" />,
  ProfileSearch: () => <div data-x="search" />
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components/profile-card/profile-card-loading", () => ({
  ProfileCardLoading: () => <div data-x="loading" />
}));
vi.mock("@/features/shared/feedback", () => ({ Feedback: () => null }));
vi.mock("@/features/shared/navbar", () => ({ Navbar: () => <nav data-x="navbar" /> }));
vi.mock("@/features/shared/scroll-to-top", () => ({ ScrollToTop: () => null }));
vi.mock("@/features/shared/theme", () => ({ Theme: () => null }));
vi.mock("@/features/structured-data", () => ({
  JsonLd: () => <script data-x="jsonld" />,
  buildProfileJsonLd: () => ({})
}));

import { isTakenDownAccount } from "@/core/dmca-accounts";
import { generateProfileMetadata } from "@/app/(dynamicPages)/profile/[username]/_helpers/generate-profile-metadata";
import ProfileLayout from "@/app/(dynamicPages)/profile/[username]/layout";

beforeEach(() => {
  prefetchQuery.mockClear();
  initI18next.mockClear();
  i18nReady.done = false;
});

describe("isTakenDownAccount (#2242)", () => {
  it("answers for listed accounts, whatever the case, and not for others", () => {
    expect(isTakenDownAccount("listed-one")).toBe(true);
    expect(isTakenDownAccount("LISTED-ONE")).toBe(true);
    expect(isTakenDownAccount("mixed-case")).toBe(true);
    expect(isTakenDownAccount("@listed-one")).toBe(true);
    expect(isTakenDownAccount("alice")).toBe(false);
    expect(isTakenDownAccount("")).toBe(false);
  });
});

describe("generateProfileMetadata for a listed account (#2242)", () => {
  it("is noindex, names no profile field and does not fetch the account", async () => {
    const meta = await generateProfileMetadata("listed-one", "posts");
    expect(meta.robots).toBe("noindex, nofollow");
    expect(String(meta.title)).not.toContain("Alice Display");
    expect(meta.description).toBeUndefined();
    expect(meta.openGraph).toBeUndefined();
    expect(meta.twitter).toBeUndefined();
    expect(prefetchQuery).not.toHaveBeenCalled();
  });

  it("an unlisted account keeps its metadata", async () => {
    const meta = await generateProfileMetadata("alice", "posts");
    expect(String(meta.title)).toContain("Alice Display");
    expect(meta.robots).toBeUndefined();
    expect(meta.openGraph).toBeDefined();
  });
});

describe("profile layout for a listed account (#2242)", () => {
  const render = async (username: string) =>
    renderToStaticMarkup(
      await ProfileLayout({ params: Promise.resolve({ username }), children: <div data-x="section">section</div> })
    );

  it("shows the notice and nothing of the profile", async () => {
    const html = await render("%40listed-one");
    // a cold server render translates only after i18n has initialised
    expect(initI18next).toHaveBeenCalled();
    expect(html).toContain("profile.taken-down");
    for (const x of ["card", "menu", "search", "section", "jsonld", "loading"]) expect(html).not.toContain(`data-x="${x}"`);
    expect(html).not.toContain("Alice Display");
    expect(prefetchQuery).not.toHaveBeenCalled();
  });

  it("an unlisted account renders its profile", async () => {
    const html = await render("alice");
    for (const x of ["card", "menu", "search", "section"]) expect(html).toContain(`data-x="${x}"`);
    expect(html).not.toContain("profile.taken-down");
  });
});
