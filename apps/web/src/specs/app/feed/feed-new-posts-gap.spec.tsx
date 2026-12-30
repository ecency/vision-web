import { act, fireEvent, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getQueryClient } from "@/core/react-query";
import { renderWithQueryClient } from "@/specs/test-utils";
import type { Entry } from "@/entities";

type Cursor = { author?: string; permlink?: string };
/** A feed of numbered posts, the newest first, and how long a page of it takes. */
const server = vi.hoisted(() => ({ newest: 0, delay: 0, isDown: false }));
const page = vi.hoisted(() => async (before?: string) => {
  const from = before ? Number(before) - 1 : server.newest;
  const rows = Array.from({ length: Math.min(20, from) }, (_, i) => `${from - i}`);
  await new Promise((resolve) => setTimeout(resolve, server.delay));
  if (server.isDown) throw new Error("no node");
  return rows.map((permlink) => ({ author: "bob", permlink, stats: { total_votes: 1 } }));
});

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return {
    ...actual,
    getPostsRankedInfiniteQueryOptions: (
      sort: string,
      tag: string,
      limit: number,
      observer: string
    ) => ({
      ...actual.getPostsRankedInfiniteQueryOptions(sort, tag, limit, observer),
      queryFn: ({ pageParam }: { pageParam: Cursor }) => page(pageParam.permlink)
    }),
    getPostsRankedQueryOptions: () => ({ queryKey: ["newest"], queryFn: () => page() }),
    getPromotedPostsQuery: () => ({ queryKey: ["promoted"], queryFn: async () => [] }),
    getMutedUsersQueryOptions: () => ({
      queryKey: ["muted"],
      queryFn: async () => [],
      enabled: false
    })
  };
});
vi.mock("@/features/shared/entry-list-content", () => ({
  EntryListContent: ({ entries }: { entries: Entry[] }) => (
    <>
      {entries.map(({ permlink }) => (
        <b key={permlink}>{permlink}</b>
      ))}
    </>
  ),
  EntryListContentLoading: () => null,
  EntryListContentNoData: () => null
}));
vi.mock("@/features/shared/detect-bottom", () => ({
  DetectBottom: ({ onBottom }: { onBottom: () => void }) => (
    <i data-testid="end" onClick={onBottom} />
  )
}));
vi.mock("@/features/shared/linear-progress", () => ({ LinearProgress: () => null }));
vi.mock("@/features/shared/user-avatar", () => ({ UserAvatar: () => null }));

import { FeedLayout } from "@/app/(dynamicPages)/feed/_components/feed-layout";
import { FeedList } from "@/app/(dynamicPages)/feed/_components/feed-list";

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const shown = () => screen.queryAllByText(/^\d+$/).map((post) => Number(post.textContent));
const chip = () => screen.queryByRole("button")?.textContent ?? null;
const scrollOn = () => fireEvent.click(screen.getByTestId("end"));
/** Numbers from the newest down to the last one, none left out and none twice. */
const down = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, i) => from - i);

const open = async (newest: number) => {
  server.newest = newest;
  renderWithQueryClient(
    <FeedLayout filter="created" tag="" observer="ecency">
      <FeedList filter="created" tag="" observer="ecency" />
    </FeedLayout>,
    { queryClient: getQueryClient() }
  );
  await wait(100);
  expect(shown()).toEqual(down(newest, newest - 19));
};
/** The feed looks for new posts every 30 s, and asks the server again after a minute. */
const publish = async (count: number) => {
  server.newest += count;
  await wait(90_000);
};

beforeEach(() => {
  vi.useFakeTimers();
  getQueryClient().clear();
  Object.assign(server, { delay: 0, isDown: false });
  window.scrollTo = vi.fn() as typeof window.scrollTo;
});
afterEach(() => vi.useRealTimers());

describe("more new posts than the chip can show", () => {
  it("are all in the feed after a click, none left out", async () => {
    await open(100);
    scrollOn();
    await wait(100);
    await publish(45);
    expect(chip()).toBe("20 new posts");
    // Nothing moves before the reader asks for it.
    expect(shown()).toEqual(down(100, 61));
    expect(window.scrollTo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button"));
    await wait(100);
    expect(shown()).toEqual(down(145, 126));
    expect(chip()).toBeNull();
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0 });

    scrollOn();
    await wait(100);
    scrollOn();
    await wait(100);
    expect(shown()).toEqual(down(145, 86));
  });

  it("are also there when the end of the old list was still loading", async () => {
    await open(100);
    await publish(45);
    server.delay = 5000;
    scrollOn();
    await wait(1000);
    fireEvent.click(screen.getByRole("button"));
    await wait(10_000);
    expect(shown()).toEqual(down(145, 126));
  });

  it("are shown without asking a node again", async () => {
    await open(100);
    await publish(20);
    server.isDown = true;
    fireEvent.click(screen.getByRole("button"));
    await wait(100);
    expect(shown()).toEqual(down(120, 101));
  });

  it("follow those that were put on top before", async () => {
    await open(100);
    await publish(3);
    fireEvent.click(screen.getByRole("button"));
    await wait(100);
    expect(shown()).toEqual(down(103, 81));
    expect(window.scrollTo).not.toHaveBeenCalled();

    await publish(30);
    fireEvent.click(screen.getByRole("button"));
    await wait(100);
    scrollOn();
    await wait(100);
    expect(shown()).toEqual(down(133, 94));
  });
});
