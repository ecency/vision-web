import React from "react";
import "@testing-library/jest-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { mockEntry } from "@/specs/test-utils";
import type { Entry } from "@/entities";

/**
 * The page of a cross-post shows the post it points at, like the other Hive
 * apps: title, author, body and tags are the original's. What a reader does
 * here (vote, comment, bookmark, menu) stays with the cross-post, whose page
 * this is, and a banner says so.
 *
 * Every part below prints which post it was given.
 */
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers({ host: "ecency.com" })
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/@bob/xp",
  useParams: () => ({}),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  redirect: vi.fn(),
  notFound: vi.fn()
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/features/i18n", () => ({ initI18next: async () => undefined }));
vi.mock("@/utils/server-app-base", () => ({ getServerAppBase: async () => "https://ecency.com" }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("../../../public/dmca/dmca-posts.json", () => ({
  default: { posts: ["@alice/taken-down"] }
}));
vi.mock("../../../public/dmca/dmca-accounts.json", () => ({
  default: { accounts: ["listedauthor"] }
}));

const chain = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/core/react-query", async () => {
  const actual = await vi.importActual<typeof import("@/core/react-query")>("@/core/react-query");
  return {
    ...actual,
    prefetchQuery: vi.fn(async (options: { queryKey: readonly unknown[] }) => {
      const key = JSON.stringify(options.queryKey);
      const data = [...chain].find(([path]) => key.includes(path))?.[1];
      if (data) actual.getQueryClient().setQueryData(options.queryKey, data);
      return data;
    })
  };
});

const part = vi.hoisted(
  () => (name: string) =>
    function Part({ entry }: { entry: Entry }) {
      return (
        <i data-part={name} data-original={entry.original_entry?.permlink}>
          {`@${entry.author}/${entry.permlink}`}
        </i>
      );
    }
);
vi.mock("@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-related-footer", () => ({
  EntryRelatedFooter: part("related")
}));
vi.mock("@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-page-discussions-wrapper", () => ({
  EntryPageDiscussionsWrapper: part("comments")
}));
vi.mock("@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-page-content-client", () => ({
  EntryPageContentClient: part("body-viewer")
}));
vi.mock("@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-page-edit-history", () => ({
  EntryPageEditHistory: part("history")
}));
vi.mock("@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-footer-controls", () => ({
  EntryFooterControls: part("votes")
}));
vi.mock("@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-page-main-info-menu", () => ({
  EntryPageMainInfoMenu: part("menu")
}));
vi.mock("@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-page-listen", () => ({
  EntryPageListen: part("words")
}));
vi.mock("@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-tags", () => ({
  EntryTags: part("tags")
}));
vi.mock("@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-footer-info", () => ({
  EntryFooterInfo: part("app")
}));
vi.mock("@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/md-handler", () => ({
  MdHandler: () => null
}));
// Rendering is the real one, but for a text that breaks it.
vi.mock("@ecency/render-helper", async () => {
  const actual = await vi.importActual<typeof import("@ecency/render-helper")>("@ecency/render-helper");
  return {
    ...actual,
    renderPostBody: (...args: Parameters<typeof actual.renderPostBody>) => {
      if (args[0] === "breaks the renderer") throw new Error("hostile markdown");
      return actual.renderPostBody(...args);
    }
  };
});
vi.mock("@/features/listen", () => ({ ListenPlayer: part("listen") }));
vi.mock("@/features/shared/entry-list-item/use-muted-authors", () => ({
  useMutedAuthors: () => undefined
}));
vi.mock("@/features/pro", () => ({ ProBadge: () => null }));
vi.mock("@/features/newsletter/runtime", () => ({
  NewsletterGate: ({ children }: React.PropsWithChildren) => <>{children}</>
}));
vi.mock("@/features/newsletter/post-subscribe-prompt", () => ({ PostSubscribePrompt: part("subscribe") }));
vi.mock("@/features/shared/entry-translate/entry-translate-inline", () => ({
  EntryTranslateInline: part("translate")
}));
vi.mock("@/features/shared", async () => ({
  ...(await vi.importActual<typeof import("@/features/shared")>("@/features/shared")),
  EntryStats: part("stats"),
  BookmarkBtn: part("bookmark"),
  UserAvatar: () => null,
  ProfileLink: ({ username, children }: any) => <a href={`/@${username}`}>{children}</a>
}));

const { getModeratedAuthorsQueryOptions } = await import("@ecency/sdk");

const ORIGINAL = {
  author: "alice",
  permlink: "orig",
  category: "photography",
  title: "Mountains",
  body: "Words of the original post.",
  json_metadata: { tags: ["photography"] }
};
const SENTENCE = "This is a cross post of [@alice/orig](/photography/@alice/orig) by @bob.<br><br>";
const CROSS_POST = {
  author: "bob",
  permlink: "xp",
  category: "hive-1",
  community: "hive-1",
  community_title: "Mountain Lovers",
  title: "Mountains (shared)",
  body: `${SENTENCE}**Look** at this`,
  json_metadata: { tags: ["cross-post"], original_author: "alice", original_permlink: "orig" }
};

function publish(entry: object) {
  const post = mockEntry(entry as Partial<Entry>);
  chain.set(`"/@${post.author}/${post.permlink}"`, post);
}

async function open(searchParams: Record<string, string> = {}) {
  const { renderToReadableStream } = await import("react-dom/server.browser");
  const { getQueryClient } = await import("@/core/react-query");
  const { default: EntryPage } = await import(
    "@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/page"
  );
  const element = await EntryPage({
    params: Promise.resolve({ author: "%40bob", permlink: "xp", category: "hive-1" }),
    searchParams: Promise.resolve(searchParams)
  });
  const stream = await renderToReadableStream(
    <QueryClientProvider client={getQueryClient()}>{element}</QueryClientProvider>
  );
  await stream.allReady;
  const page = document.createElement("div");
  page.innerHTML = await new Response(stream as unknown as BodyInit).text();
  return {
    page,
    of: (name: string) => page.querySelector(`[data-part="${name}"]`)?.textContent,
    banner: page.querySelector(".cross-post-banner")
  };
}

vi.setConfig({ testTimeout: 30_000 });

beforeEach(async () => {
  const { getQueryClient } = await import("@/core/react-query");
  getQueryClient().clear();
  chain.clear();
  publish(ORIGINAL);
  publish(CROSS_POST);
});

describe("the page of a cross-post", () => {
  it("shows the whole original", async () => {
    const { page, of } = await open();
    expect(page.querySelector("h1")).toHaveTextContent(/^Mountains$/);
    expect(page.querySelectorAll("#post-body")).toHaveLength(1);
    expect(page.querySelector("#post-body")).toHaveTextContent("Words of the original post.");
    for (const name of ["words", "listen", "translate", "body-viewer", "tags", "app", "subscribe"]) {
      expect([name, of(name)]).toEqual([name, "@alice/orig"]);
    }
  });

  it("keeps votes, comments and everything about this page with the cross-post", async () => {
    const { of } = await open();
    for (const name of ["votes", "comments", "stats", "bookmark", "menu", "history", "related"]) {
      expect([name, of(name)]).toEqual([name, "@bob/xp"]);
    }
  });

  it("gives both menus the original too: that is what they cross-post and translate", async () => {
    const { page } = await open();
    for (const name of ["votes", "menu"]) {
      expect(page.querySelector(`[data-part=${name}]`)).toHaveAttribute("data-original", "orig");
    }
  });

  it("says who shared it, where and with which words, and leads to the original", async () => {
    const { page, banner } = await open();
    expect(banner?.querySelector('a[href="/@bob"]')).toHaveTextContent("@bob");
    expect(banner).toHaveTextContent("Mountain Lovers");
    expect(banner?.querySelector("strong")).toHaveTextContent("Look");
    expect(banner).not.toHaveTextContent("This is a cross post of");
    expect(page.querySelectorAll('a[href="/@alice/orig"]')).toHaveLength(2);
    expect(page).toHaveTextContent("entry.cross-post-votes-note");
  });

  it("shows the words of a cross-post that does not begin with the usual sentence", async () => {
    publish({ ...CROSS_POST, body: "Shared from another app, with my thoughts." });
    expect((await open()).banner).toHaveTextContent("Shared from another app, with my thoughts.");
  });

  it("plays a video in the words of the cross-poster: nothing else starts it there", async () => {
    publish({ ...CROSS_POST, body: `${SENTENCE}https://www.youtube.com/watch?v=dQw4w9WgXcQ` });
    expect((await open()).banner?.querySelector("iframe")?.src).toContain("youtube.com/embed/dQw4w9WgXcQ");
  });

  it("shows the original also when the words of the cross-poster can not be rendered", async () => {
    publish({ ...CROSS_POST, body: `${SENTENCE}breaks the renderer` });
    const { page, banner } = await open();
    expect(banner).toHaveTextContent("breaks the renderer");
    expect(page.querySelector("#post-body")).toHaveTextContent("Words of the original post.");
  });

  it("names no article of its own to search engines", async () => {
    expect((await open()).page.querySelector('script[type="application/ld+json"]')).toBeNull();
  });

  it("gives the raw text of the cross-post when asked for it", async () => {
    const { page } = await open({ raw: "" });
    expect(page.querySelector("pre#post-body")).toHaveTextContent("This is a cross post of");
  });

  it.each([
    ["the original", { original: ["photography", "nsfw"], crossPost: ["cross-post"] }],
    ["the cross-post", { original: ["photography"], crossPost: ["cross-post", "nsfw"] }]
  ])("asks before it shows adult content that %s names so", async (_, tags) => {
    publish({ ...ORIGINAL, json_metadata: { tags: tags.original } });
    publish({ ...CROSS_POST, json_metadata: { ...CROSS_POST.json_metadata, tags: tags.crossPost } });
    const { page } = await open();
    expect(page.querySelectorAll(".nsfw-warning")).toHaveLength(1);
    expect(page.querySelector("#post-body")).toBeNull();
  });

  it("warns about the original as about any post", async () => {
    const stats = { flag_weight: 0, gray: true, hide: false, total_votes: 3 };
    publish({ ...ORIGINAL, author_reputation: 60, stats });
    expect((await open()).page.querySelector(".hidden-warning")).not.toBeNull();
    publish(ORIGINAL);
    publish({ ...CROSS_POST, author_reputation: 60, stats });
    expect((await open()).page.querySelector(".hidden-warning")).not.toBeNull();
  });

  it("covers the words of an account on the mute list, not those of the other one", async () => {
    vi.mocked(getModeratedAuthorsQueryOptions).mockReturnValue({
      queryKey: ["moderated"],
      queryFn: async () => ["bob"],
      initialData: ["bob"]
    } as never);
    const { page, banner } = await open();
    expect(banner).not.toHaveTextContent("Look at this");
    expect(banner).toHaveTextContent("discussion.flagged-account-warning");
    expect(page.querySelector("#post-body")).toHaveTextContent("Words of the original post.");
    // The raw view is the text of the cross-post.
    expect((await open({ raw: "" })).page.querySelector("#post-body")).toBeNull();
    vi.mocked(getModeratedAuthorsQueryOptions).mockReturnValue({
      queryKey: ["moderated"],
      queryFn: async () => ["alice"],
      initialData: ["alice"]
    } as never);
    const { getQueryClient } = await import("@/core/react-query");
    getQueryClient().clear();
    const other = await open();
    expect(other.banner).toHaveTextContent("Look at this");
    expect(other.page.querySelector("#post-body")).toBeNull();
  });
});

describe("a cross-post whose original can not be shown", () => {
  const point = (original_author: string, original_permlink: string) =>
    publish({
      ...CROSS_POST,
      json_metadata: { ...CROSS_POST.json_metadata, original_author, original_permlink }
    });

  it.each([
    ["is gone", () => chain.delete('"/@alice/orig"')],
    ["is empty", () => publish({ ...ORIGINAL, body: "" })],
    ["is a reply", () => publish({ ...ORIGINAL, parent_author: "carol", parent_permlink: "p", depth: 1 })],
    [
      "is a cross-post too",
      () => {
        publish({ ...ORIGINAL, permlink: "first", title: "The first one" });
        publish({
          ...ORIGINAL,
          json_metadata: { tags: ["cross-post"], original_author: "alice", original_permlink: "first" }
        });
      }
    ],
    [
      "was taken down",
      () => {
        publish({ ...ORIGINAL, permlink: "taken-down" });
        point("alice", "taken-down");
      }
    ],
    [
      "is of an account that was taken down",
      () => {
        publish({ ...ORIGINAL, author: "listedauthor" });
        point("listedauthor", "orig");
      }
    ]
  ])("is a page of its own when it %s", async (_, change) => {
    change();
    const { page, of, banner } = await open();
    expect(banner).toBeNull();
    expect(page.querySelector("h1")).toHaveTextContent("Mountains (shared)");
    expect(page.querySelector("#post-body")).toHaveTextContent("Look at this");
    expect(page).not.toHaveTextContent("Words of the original post.");
    expect(of("tags")).toBe("@bob/xp");
    expect(page.querySelector('script[type="application/ld+json"]')).not.toBeNull();
  });
});
