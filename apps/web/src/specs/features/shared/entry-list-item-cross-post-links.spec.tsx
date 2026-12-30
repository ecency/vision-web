import React from "react";
import { render } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockEntry } from "@/specs/test-utils";

/**
 * #1494: a cross-post card shows the ORIGINAL post (its title, summary, image,
 * author, tag and reply count), and every link on it leads to that original.
 * The muted-content child used to carry `isCrossPost ? entryProp : entry`
 * ternaries that were dead (its flag was read off the already-unwrapped entry);
 * computing the flag "correctly" there would have repointed the title, body and
 * thumbnail at the cross-post wrapper while the card's reply-count link kept
 * the original. This spec pins all of them to the same target.
 *
 * What the cross-post itself decides stays its own: its place in the list (time,
 * pin) and whether the community muted it. Its own page is one link away.
 */

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));

vi.mock("@ecency/render-helper", () => ({
  setProxyBase: vi.fn(),
  postBodySummary: vi.fn((entry: any) => `summary:${entry?.permlink ?? ""}`),
  getPostBodyText: vi.fn((entry: any) => `summary:${entry?.permlink ?? ""}`),
  catchPostImage: vi.fn(() => "https://i.ecency.com/p/HASH?format=match&mode=fit&width=600&height=500"),
  getEntryCardImage: vi.fn(() => "https://i.ecency.com/p/HASH?format=match&mode=fit&width=600&height=500"),
  getEntryCardImageRawUrl: vi.fn(() => "https://img.host/photo.png"),
  buildSrcSet: vi.fn(() => ""),
  proxifyImageSrc: vi.fn(() => ""),
  IMAGE_SIZES: "(max-width: 768px) 100vw, 700px"
}));

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk"))
}));

vi.mock("next/image", () => ({
  default: ({ src, alt }: any) => <img src={src} alt={alt ?? ""} />
}));

// A real-logic EntryLink (href from makeEntryPath) so each link's target is the
// one the app would render; the rest of the barrel is inert.
vi.mock("@/features/shared", async () => {
  const { makeEntryPath } =
    await vi.importActual<typeof import("@/utils/make-path")>("@/utils/make-path");
  const Real = await import("react");
  const Stub = () => null;
  return {
    EntryLink: ({ entry, children, className }: any) =>
      Real.createElement(
        "a",
        {
          href: makeEntryPath(entry.category, entry.author, entry.permlink),
          className,
          "data-entry-link": ""
        },
        children
      ),
    ProfileLink: ({ username, children }: any) =>
      Real.createElement("a", { href: `/@${username}` }, children),
    EcencySourceBadge: Stub,
    UserAvatar: Stub,
    ProfilePopover: Stub,
    TimeLabel: ({ created }: any) => Real.createElement("time", null, created),
    EntryVoteBtn: Stub,
    EntryPayout: Stub,
    EntryVotes: Stub,
    EntryReblogBtn: Stub,
    EntryTipBtn: Stub,
    EntryMenu: ({ entry }: any) =>
      Real.createElement("i", { "data-menu": "" }, `@${entry.author}/${entry.permlink}`),
  };
});

vi.mock("@/features/shared/tag", () => ({
  TagLink: ({ children }: any) => React.createElement("span", null, children)
}));
vi.mock("@/features/shared/entry-list-item/entry-list-item-client-init", () => ({
  EntryListItemClientInit: () => null
}));
vi.mock("@/features/shared/entry-list-item/entry-list-item-poll-icon", () => ({
  EntryListItemPollIcon: () => null
}));

import { EntryListItem } from "@/features/shared/entry-list-item";

import { useVisibleEntries } from "@/features/shared/entry-list-item/use-muted-authors";
import { renderHook } from "@testing-library/react";
import { getMutedUsersQueryOptions } from "@ecency/sdk";
import { useActiveAccount } from "@/core/hooks/use-active-account";

vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: vi.fn(() => ({ activeUser: null, account: null }))
}));

type Parts = { original?: object; crossPost?: object };

function renderCard({ original: originalPart, crossPost: crossPostPart }: Parts = {}) {
  const original = mockEntry({
    author: "alice",
    permlink: "original-post",
    category: "photography",
    title: "Original Title",
    children: 2,
    created: "2023-02-19T23:52:57",
    json_metadata: { tags: ["photography"], image: ["https://img.host/photo.png"] },
    ...originalPart
  });
  const crossPost = mockEntry({
    author: "bob",
    permlink: "cross-post-wrapper",
    category: "hive-123456",
    title: "Cross post",
    children: 0,
    created: "2023-02-20T17:57:24",
    json_metadata: { tags: ["cross-post"] },
    original_entry: original,
    ...crossPostPart
  } as never);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <EntryListItem entry={crossPost} order={0} community={{ name: "hive-123456" } as never} />
    </QueryClientProvider>
  );
}

describe("cross-post card links (#1494)", () => {
  it("points the title, summary, thumbnail and reply count at the original post", () => {
    const { container } = renderCard();

    const title = container.querySelector(".item-title")!.closest("a");
    const summary = container.querySelector(".item-summary .item-body")!.closest("a");
    const thumbnail = container.querySelector(".item-image a");
    const replies = container.querySelector(".entry-actions a[title]");

    expect(title).toHaveAttribute("href", "/@alice/original-post");
    expect(summary).toHaveAttribute("href", "/@alice/original-post");
    expect(thumbnail).toHaveAttribute("href", "/@alice/original-post");
    expect(replies).toHaveAttribute("href", "/@alice/original-post");
  });

  it("leads to the cross-post itself only by the words that it is one", () => {
    const { container } = renderCard();
    const links = Array.from(container.querySelectorAll("a[href]")).filter((a) =>
      a.getAttribute("href")?.includes("cross-post-wrapper")
    );
    expect(links.map((a) => a.textContent)).toEqual(["entry-list-item.cross-posted"]);
    // The cross-post banner names the original as well.
    expect(container.querySelector(".cross-item-link")).toHaveAttribute("href", "/@alice/original-post");
  });
});

describe("what a cross-post card takes from the cross-post", () => {
  const stats = (rest: object) => ({ flag_weight: 0, gray: false, hide: false, total_votes: 3, ...rest });

  it("has the time of the cross-post, which is its place in the list", () => {
    expect(renderCard().container.querySelector("time")).toHaveTextContent("2023-02-20T17:57:24");
  });

  it("is pinned when the community pinned the cross-post, not when another pinned the original", () => {
    const pinned = renderCard({ crossPost: { stats: stats({ is_pinned: true }) } });
    expect(pinned.container.querySelector(".pinned")).toBeInTheDocument();
    const elsewhere = renderCard({ original: { stats: stats({ is_pinned: true }) } });
    expect(elsewhere.container.querySelector(".pinned")).not.toBeInTheDocument();
  });

  // A moderator pins and mutes the post of their own community, and an author
  // deletes what they opened the menu of.
  it("has the menu of the cross-post", () => {
    expect(renderCard().container.querySelector("[data-menu]")).toHaveTextContent(/^@bob\/cross-post-wrapper$/);
  });

  it.each([
    ["the cross-post", "crossPost"],
    ["the original", "original"]
  ])("is dimmed when %s is muted", (_, part) => {
    const { container } = renderCard({ [part]: { stats: stats({ gray: true }) } });
    expect(container.querySelector(".entry-preview")).toHaveClass("opacity-50");
    expect(container).toHaveTextContent("g.modmuted-message");
  });

  it.each([
    ["the original", "original", ["photography", "nsfw"]],
    ["the cross-post", "crossPost", ["cross-post", "nsfw"]]
  ])("asks before it shows adult content that only %s names so", (_, part, tags) => {
    const { container } = renderCard({ [part]: { json_metadata: { tags } } });
    expect(container.querySelector(".item-nsfw")).toBeInTheDocument();
    expect(container.querySelector(".item-title")).not.toBeInTheDocument();
  });

  it("is not in the list of a reader who muted the author of the original", () => {
    vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "carol" } } as never);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    queryClient.setQueryData(getMutedUsersQueryOptions("carol").queryKey, ["alice"] as never);
    const rows = [
      { author: "bob", original_entry: { author: "alice" } },
      { author: "bob", original_entry: { author: "dave" } },
      { author: "bob" }
    ];
    const { result } = renderHook(() => useVisibleEntries(rows), {
      wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    });
    expect(result.current).toEqual(rows.slice(1));
  });
});
