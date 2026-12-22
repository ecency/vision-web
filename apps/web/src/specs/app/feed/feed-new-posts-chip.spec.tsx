import { act, fireEvent, screen } from "@testing-library/react";
import { QueryKeys } from "@ecency/sdk";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getQueryClient } from "@/core/react-query";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";
import type { Entry } from "@/entities";

const server = vi.hoisted(() => ({ rows: [] as Entry[] }));
const post = (permlink: string, extra: Partial<Entry> = {}) =>
  mockEntry({ author: "bob", permlink, stats: { total_votes: 1 } as any, ...extra });
const page = [post("a"), post("b"), post("c")];

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getPostsRankedQueryOptions: () => ({ queryKey: ["ranked"], queryFn: async () => server.rows }),
  getAccountPostsQueryOptions: () => ({ queryKey: ["account"], queryFn: async () => server.rows })
}));
vi.mock("@/api/queries", async () => ({
  ...(await vi.importActual<object>("@/api/queries")),
  usePostsFeedQuery: () => ({ data: { pages: [page.slice(0, 2), page.slice(2)] }, isFetching: false })
}));
vi.mock("@/features/shared/entry-list-content", () => ({
  EntryListContent: ({ entries }: { entries: Entry[] }) => (
    <p data-testid="revealed">{entries.map(({ permlink }) => permlink).join()}</p>
  )
}));
vi.mock("@/features/shared/linear-progress", () => ({ LinearProgress: () => null }));
vi.mock("@/features/shared/user-avatar", () => ({ UserAvatar: () => null }));

import { FeedLayout } from "@/app/(dynamicPages)/feed/_components/feed-layout";

const renderFeed = (filter: string, tag = "") =>
  renderWithQueryClient(
    <FeedLayout tag={tag} filter={filter} observer="ecency">
      <div />
    </FeedLayout>
  );
/** The feed looks for new posts every 30 s, and asks the server again after a minute. */
const poll = async (rows: Entry[]) => {
  server.rows = rows;
  await act(async () => void (await vi.advanceTimersByTimeAsync(90_000)));
};
const chip = () => screen.queryByRole("button")?.textContent ?? null;

beforeEach(() => {
  vi.useFakeTimers();
  getQueryClient().clear();
});
afterEach(() => vi.useRealTimers());

describe("the new posts chip", () => {
  it.each([
    ["created", ""],
    ["feed", "@alice"]
  ])("counts the posts that are not on the page yet: %s", async (filter, tag) => {
    renderFeed(filter, tag);
    await poll([post("new"), ...page]);
    expect(chip()).toBe("1 new post");
  });

  it("does not count the rest of the page when its first post is gone", async () => {
    renderFeed("created");
    await poll([post("new"), page[1], page[2]]);
    expect(chip()).toBe("1 new post");
  });

  it("does not count a post it has shown already", async () => {
    renderFeed("created");
    await poll([post("n2"), post("n1"), ...page]);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByTestId("revealed").textContent).toBe("n2,n1");

    // The first of them was deleted.
    await poll([post("n3"), post("n1"), ...page]);
    expect(chip()).toBe("1 new post");
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByTestId("revealed").textContent).toBe("n3,n2,n1");
  });

  it.each(["trending", "hot"])("is not on a feed that is not sorted by time: %s", async (filter) => {
    const key = QueryKeys.posts.postsRanked(filter, "", 20, "ecency");
    getQueryClient().setQueryData(key, { pages: [page], pageParams: [undefined] });
    renderFeed(filter);
    await poll([post("c", { children: 9 }), post("up"), post("a"), post("b")]);
    expect(chip()).toBeNull();
    // What the rows on the page say is still refreshed.
    const cached = getQueryClient().getQueryData<{ pages: Entry[][] }>(key);
    expect(cached?.pages[0].map(({ permlink, children }) => [permlink, children])).toEqual([
      ["a", page[0].children],
      ["b", page[1].children],
      ["c", 9]
    ]);
  });
});
