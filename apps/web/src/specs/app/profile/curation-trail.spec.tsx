import { act, screen, waitFor } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockEntry, mockFullAccount, renderWithQueryClient } from "@/specs/test-utils";
import type { Entry } from "@/entities";

const calls = vi.hoisted(() => ({ pages: [] as number[], feed: vi.fn(), renders: 0 }));
const server = vi.hoisted(() => ({ pages: Infinity }));

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountVoteHistoryInfiniteQueryOptions: () => ({
    queryKey: ["votes"],
    initialPageParam: 1,
    queryFn: async ({ pageParam }: { pageParam: number }) => {
      calls.pages.push(pageParam);
      return {
        // Three days of votes on each page.
        lastDate: pageParam * 3,
        lastItemFetched: 10 - pageParam,
        entries: [mockEntry({ permlink: `voted-${pageParam}` })]
      };
    },
    getNextPageParam: (_last: unknown, _all: unknown, page: number) => (page < server.pages ? page + 1 : undefined)
  })
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("react-in-viewport", () => ({ useInViewport: () => ({ inViewport: true }) }));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => "row" }));
vi.mock("@/core/react-query", () => ({ prefetchRequired: async () => mockFullAccount() }));
vi.mock("@/app/(dynamicPages)/profile/[username]/_helpers", () => ({ generateProfileMetadata: vi.fn() }));
vi.mock("@/api/queries", () => ({
  usePostsFeedQuery: (...args: unknown[]) => {
    calls.feed(...args);
    return { isFetching: false };
  }
}));
vi.mock("@/features/shared", async () => ({
  ...(await vi.importActual<object>("@/features/shared/detect-bottom")),
  EntryListContent: ({ entries }: { entries: Entry[] }) => {
    calls.renders++;
    return <p data-testid="rows">{entries.map(({ permlink }) => permlink).join()}</p>;
  },
  EntryListLoadingItem: () => null,
  LinearProgress: () => null
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components", async () => ({
  ...(await vi.importActual<object>(
    "@/app/(dynamicPages)/profile/[username]/_components/curation-trail"
  ))
}));

import TrailPage from "@/app/(dynamicPages)/profile/[username]/trail/page";

const open = async (rows: string) => {
  renderWithQueryClient(await TrailPage({ params: Promise.resolve({ username: "alice" }) }));
  await waitFor(() => expect(screen.getByTestId("rows").textContent).toBe(rows));
};
/** Nothing is asked for and nothing is drawn again. */
const expectRest = async (pages: number[]) => {
  await act(async () => {});
  const renders = calls.renders;
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 100))));
  expect(calls.pages).toEqual(pages);
  expect(calls.renders).toBe(renders);
};

beforeEach(() => {
  calls.pages.length = 0;
  calls.feed.mockClear();
  server.pages = Infinity;
});

describe("curation trail", () => {
  it("stops at votes older than a week, also when the query names a next page for ever", async () => {
    await open("voted-1,voted-2,voted-3");
    await expectRest([1, 2, 3]);
  });

  it("stops when there is nothing more to load", async () => {
    server.pages = 2;
    await open("voted-1,voted-2");
    await expectRest([1, 2]);
  });

  it("does not ask for a feed of posts beside the votes", async () => {
    await open("voted-1,voted-2,voted-3");
    expect(calls.feed).not.toHaveBeenCalled();
  });
});
