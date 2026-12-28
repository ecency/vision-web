import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server.browser";

// #2242: an account on the takedown accounts list has its whole profile taken
// down. The middleware rewrites every URL under the name to one notice page,
// so no profile page, layout or fetch runs for it: a layout that drops its
// children still has the page rendered into the RSC payload.
vi.mock("../../../../public/dmca/dmca-accounts.json", () => ({
  default: { accounts: ["listed-one", "Mixed-Case"] }
}));

const i18nReady = { done: false };
vi.mock("i18next", () => ({ default: { t: (k: string) => (i18nReady.done ? k : "NOT-INITIALISED") } }));
const initI18next = vi.fn(async () => {
  i18nReady.done = true;
});
vi.mock("@/features/i18n", () => ({ initI18next: () => initI18next() }));

import { isTakenDownAccount } from "@/core/dmca-accounts";
import { handleTakenDownAccountRewrite } from "@/features/next-middleware";
import TakenDownPage, { generateMetadata } from "@/app/(staticPages)/taken-down/page";
import enUS from "@/features/i18n/locales/en-US.json";
import { middleware } from "@/middleware";

beforeEach(() => {
  initI18next.mockClear();
  i18nReady.done = false;
});

describe("isTakenDownAccount (#2242)", () => {
  it("answers for listed accounts, whatever the case, and not for others", () => {
    expect(isTakenDownAccount("listed-one")).toBe(true);
    expect(isTakenDownAccount("LISTED-ONE")).toBe(true);
    expect(isTakenDownAccount("mixed-case")).toBe(true);
    expect(isTakenDownAccount("@listed-one")).toBe(true);
    // the profile and agent routes drop every "@" and "%40", so the check must too
    expect(isTakenDownAccount("listed@-one")).toBe(true);
    expect(isTakenDownAccount("%40listed-one")).toBe(true);
    expect(isTakenDownAccount("@")).toBe(false);
    expect(isTakenDownAccount("alice")).toBe(false);
    expect(isTakenDownAccount("")).toBe(false);
  });
});

describe("handleTakenDownAccountRewrite (#2242)", () => {
  const target = (path: string) => {
    const res = handleTakenDownAccountRewrite(new NextRequest(`https://ecency.com${path}`));
    const header = res?.headers.get("x-middleware-rewrite");
    return header ? new URL(header, "https://ecency.com").pathname : null;
  };

  it("sends every URL under a listed name to the notice", () => {
    for (const p of [
      "/@listed-one",
      "/@listed-one/",
      "/@listed-one/posts",
      "/@listed-one/wallet/hive",
      "/@listed-one/some-permlink",
      "/@listed-one/rss.xml",
      "/@LISTED-ONE/comments",
      "/@mixed-case",
      "/profile/@listed-one/followers",
      "/profile/%40listed-one",
      "/%40listed-one/posts",
      // the internal routes the rewrites point at, reached directly
      "/profile/listed-one",
      "/profile/listed-one/wallet",
      "/entry/photography/@listed-one/a-post",
      "/entry/photography/listed-one/a-post",
      "/waves/listed-one/a-wave",
      "/waves/@listed-one/a-wave",
      "/feed/feed/@listed-one",
      // category-prefixed aliases and the editor
      "/created/@listed-one/a-post/agent-md",
      "/created/@listed-one/a-post/agent-json",
      "/hive-123456/@listed-one/a-post/agent-discussion",
      "/hive-123456/@listed-one/a-post/edit",
      "/hive-123456/@listed-one/a-post",
      "/publish/entry/@listed-one/a-post",
      "/publish/entry/listed-one/a-post",
      // an "@" or "%40" inside the name, which the routes strip
      "/profile/listed@-one",
      "/entry/created/listed@-one/a-post/agent-md"
    ]) {
      expect(target(p), p).toBe("/taken-down");
    }
  });

  it("leaves other names, longer names and other routes alone", () => {
    for (const p of [
      "/@alice",
      "/@alice/posts",
      "/@listed-one-two",
      "/@listed-onex/posts",
      "/trending/listed-one",
      "/created/listed-one",
      "/profile/alice",
      "/entry/listed-one/@alice/a-post",
      "/waves/alice/listed-one",
      "/created/@alice/a-post/agent-md",
      "/hive-123456/@alice/listed-one/edit",
      "/publish/entry/alice/listed-one",
      "/",
      "/taken-down"
    ]) {
      expect(target(p), p).toBeNull();
    }
  });
});

describe("middleware (#2242)", () => {
  it("rewrites whatever the method, not only GET and HEAD", async () => {
    for (const method of ["HEAD", "PROPFIND", "SEARCH"]) {
      const res = await middleware(new NextRequest("https://ecency.com/@listed-one", { method }), { waitUntil: () => {} } as never);
      const header = res?.headers.get("x-middleware-rewrite");
      expect(header && new URL(header, "https://ecency.com").pathname, method).toBe("/taken-down");
    }
  });

  it("rewrites a listed profile and a listed author's post and agent URLs", async () => {
    for (const p of ["/@listed-one/posts", "/@listed-one/a-post", "/@listed-one/a-post.md"]) {
      const res = await middleware(new NextRequest(`https://ecency.com${p}`), { waitUntil: () => {} } as never);
      const header = res?.headers.get("x-middleware-rewrite");
      expect(header && new URL(header, "https://ecency.com").pathname, p).toBe("/taken-down");
    }
  });
});

describe("the taken-down notice page (#2242)", () => {
  it("gives no reason, because the list does not record one", () => {
    expect(enUS.profile["taken-down"]).toBe("This profile is not available.");
  });

  it("shows the notice once i18n is ready and stays out of search results", async () => {
    const html = renderToStaticMarkup(await TakenDownPage());
    expect(initI18next).toHaveBeenCalled();
    expect(html).toContain("profile.taken-down");
    const meta = await generateMetadata();
    expect(meta.robots).toBe("noindex, nofollow");
  });
});
