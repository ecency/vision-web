import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getAccountPostsQueryOptions, getPostsRankedQueryOptions } from "@ecency/sdk";
import React, { useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { makeQueryClient } from "@/core/react-query";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";
import type { Entry } from "@/entities";

vi.mock("@/utils/data-limit", () => ({ useDataLimit: () => 3 }));
vi.mock("@/features/shared", () => ({ error: vi.fn() }));
vi.mock("@/app/decks/_components/columns/content-viewer", () => ({ DeckPostViewer: () => null }));
// The virtual list renders no rows without a layout.
vi.mock("react-virtualized", async () => ({
  ...(await vi.importActual<object>("react-virtualized")),
  AutoSizer: ({ children }: any) => children({ height: 5000, width: 400 })
}));
vi.mock("@/app/decks/_components/columns/deck-items", () => ({
  ListItemSkeleton: () => <i>loading</i>,
  // A click stands for the row coming into view. It stays there, and is told again on every change.
  SearchListItem: ({ entry, onAppear }: { entry: Entry; onAppear: () => void }) => {
    const [isInView, setIsInView] = useState(false);
    useEffect(() => {
      if (isInView) onAppear();
    }, [isInView, onAppear]);
    return (
      <button data-testid="row" onClick={() => setIsInView(true)}>
        {entry.permlink}
      </button>
    );
  }
}));

import { DeckCommunityColumn } from "@/app/decks/_components/columns/deck-community-column";
import { DeckTrendingColumn } from "@/app/decks/_components/columns/deck-trending-column";
import { DeckUserColumn } from "@/app/decks/_components/columns/deck-user-column";
import { useFeedRows } from "@/app/decks/_components/utils/use-feed-rows";

/** What the server lists, best first. The newest post is not the first one. */
let ranking: Entry[];
let requests: string[];
let gate: Promise<void> | null;
let isDown: boolean;
/** No page that has this post can be read. */
let unreadable: string | undefined;

const post = (permlink: string, day: number, isPinned = false) =>
  mockEntry({
    author: "alice",
    permlink,
    created: `2026-12-${String(day).padStart(2, "0")}T00:00:00`,
    stats: { is_pinned: isPinned } as Entry["stats"]
  });

const options = (sort: unknown, since: unknown, limit: unknown) =>
  ({
    queryKey: ["feed", sort, since, limit],
    queryFn: async () => {
      requests.push(`${sort}:${since || "start"}`);
      if (isDown) throw new Error("Network Error");
      const at = since ? ranking.findIndex((e) => e.permlink === since) + 1 : 0;
      if (since && !at) throw new Error(`Assert Exception:Post alice/${since} does not exist`);
      const page = ranking.slice(at, at + Number(limit));
      if (page.some(({ permlink }) => permlink === unreadable)) throw new Error("Internal Error");
      if (gate) await gate;
      return page;
    }
  }) as any;

const shared = { updateIntervalMs: 60_000, username: "alice" };
const columns = {
  community: (contentType: string) => (
    <DeckCommunityColumn id="c" settings={{ ...shared, contentType, tag: "hive-1" }} />
  ),
  user: (contentType: string) => <DeckUserColumn id="c" settings={{ ...shared, contentType }} />
};

const rows = () => screen.queryAllByTestId("row").map((row) => row.textContent);
const scrollToEnd = async () => {
  await act(async () => {
    fireEvent.click(screen.getAllByTestId("row").at(-1)!);
  });
};
const reload = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "decks.reload" }));
  });
};
const newRowsButton = (view: { container: HTMLElement }) =>
  view.container.querySelector<HTMLElement>(".new-coming-data.active");
const showNewRows = (view: { container: HTMLElement }) =>
  fireEvent.click(within(newRowsButton(view)!).getByRole("button"));

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as any;
  requests = [];
  gate = null;
  isDown = false;
  unreadable = undefined;
  ranking = [
    post("top", 3),
    post("newest", 20),
    post("oldest", 1),
    post("fourth", 10),
    post("fifth", 12)
  ];
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" } } as any);
  vi.mocked(getPostsRankedQueryOptions).mockImplementation((sort, _author, permlink, limit) =>
    options(sort, permlink, limit)
  );
  vi.mocked(getAccountPostsQueryOptions).mockImplementation(
    (_username, sort, _author, permlink, limit) => options(sort, permlink, limit)
  );
});

describe.each([
  ["community column with a ranking", "trending", columns.community],
  ["user column, by date", "posts", columns.user]
])("%s", (_, sort, column) => {
  const isRanking = sort === "trending";
  const start = async (contentType = sort) => {
    const queryClient = new QueryClient({
      // The app's own setting: an answer is fresh for a minute.
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } }
    });
    const view = renderWithQueryClient(column(contentType), { queryClient });
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
    return view;
  };

  it("asks once and keeps the order of the server", async () => {
    await start();
    expect(rows()).toEqual(["top", "newest", "oldest"]);
    expect(requests).toEqual([`${sort}:start`]);
  });

  it("goes on after the last row of the server until nothing follows", async () => {
    await start();
    await scrollToEnd();
    expect(requests).toEqual([`${sort}:start`, `${sort}:oldest`]);
    expect(rows()).toEqual(["top", "newest", "oldest", "fourth", "fifth"]);

    await scrollToEnd();
    expect(requests.slice(2)).toEqual([`${sort}:fifth`]);
    expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
    const asked = requests.length;
    await scrollToEnd();
    expect(requests).toHaveLength(asked);
  });

  it.runIf(isRanking)("shows a post once when it moved between two pages", async () => {
    await start();
    ranking = [
      post("fourth", 10),
      post("newest", 20),
      post("oldest", 1),
      post("top", 3),
      post("fifth", 12)
    ];
    await scrollToEnd();
    expect(rows()).toEqual(["top", "newest", "oldest", "fifth"]);
  });

  it("asks the server on a reload, offers new posts and goes on from the last loaded one", async () => {
    const view = await start();
    await scrollToEnd();
    ranking = [post("breaking", 21), ...ranking, post("sixth", 2)];

    const asked = requests.length;
    await reload();
    expect(requests[asked]).toBe(`${sort}:start`);
    expect(rows()).toEqual(["top", "newest", "oldest", "fourth", "fifth"]);

    showNewRows(view);
    expect(rows()).toEqual(["breaking", "top", "newest", "oldest", "fourth", "fifth"]);
    expect(newRowsButton(view)).toBeNull();

    await scrollToEnd();
    expect(rows().at(-1)).toBe("sixth");
    expect(newRowsButton(view)).toBeNull();
  });

  it("goes on below while new posts wait behind their button", async () => {
    const view = await start();
    ranking = [post("breaking", 21), ...ranking];
    await reload();
    await scrollToEnd();
    expect(rows()).toEqual(["top", "newest", "oldest", "fourth", "fifth"]);
    expect(newRowsButton(view)).not.toBeNull();
  });

  it("offers nothing when a reload brought nothing new", async () => {
    const view = await start();
    await reload();
    expect(requests).toHaveLength(2);
    expect(newRowsButton(view)).toBeNull();
    expect(rows()).toEqual(["top", "newest", "oldest"]);
  });

  const twelve = Array.from({ length: 12 }, (_, i) => post(`p${i + 1}`, 28 - i));
  it.each([
    ["the first one is gone", twelve.slice(1)],
    ["the last one is gone", twelve.filter(({ permlink }) => permlink !== "p3")],
    ["the first one has fallen", [...twelve.slice(1, 9), twelve[0], ...twelve.slice(9)]]
  ])("shows every post once when a reload finds that %s", async (_case, next) => {
    ranking = twelve;
    const view = await start();
    ranking = next;
    await reload();
    // By date it is no news that older ones follow.
    if (!isRanking) expect(newRowsButton(view)).toBeNull();
    for (let i = 0; i < 5; i++) await scrollToEnd();
    expect(rows()).toEqual(twelve.map(({ permlink }) => permlink));
    expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
  });

  const [p1, p2, p3, p4, p5, p6, ...others] = twelve;
  // By date too: a post is reblogged again, or pinned no longer.
  it.each([
    ["one of the first page is gone", [p1, p3, p4, p5, p6, ...others]],
    ["two have changed places at the end of the first page", [p1, p2, p4, p3, p5, p6, ...others]],
    ["a lower one has climbed to the first page", [p1, p2, p6, p3, p4, p5, ...others]],
    ["the first one has fallen", [p2, p3, p4, p5, p1, p6, ...others]],
    [
      "the first one ends the first page, with a new one below it",
      [post("n3", 29), post("n2", 29), p1, post("n1", 29), p2, p3, p4, p5, p6, ...others]
    ]
  ])("has every post in its place when %s below several pages", async (_case, next) => {
    ranking = twelve;
    const view = await start();
    await scrollToEnd();
    await scrollToEnd();
    expect(rows()).toHaveLength(9);

    ranking = next;
    await reload();
    ranking = [post("breaking", 30), ...next];
    await reload();
    showNewRows(view);
    for (let i = 0; i < 5; i++) await scrollToEnd();
    expect(rows()).toEqual(ranking.map(({ permlink }) => permlink));
    expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
  });

  const climber = post("climber", 1);
  it.runIf(isRanking).each([
    ["the first page", [p1, p2, climber, p3, p4, p5, p6, ...others]],
    ["a later page", [p1, p2, p3, p4, climber, p5, p6, ...others]],
    ["the last loaded place", [p1, p2, p3, p4, p5, climber, p6, ...others]]
  ])("lets a post that enters %s wait behind the button", async (_case, next) => {
    ranking = twelve;
    const view = await start();
    await scrollToEnd();
    ranking = next;
    for (let i = 0; i < 3; i++) await reload();
    expect(rows()).toEqual(twelve.slice(0, 6).map(({ permlink }) => permlink));
    expect(newRowsButton(view)).not.toBeNull();
    for (let i = 0; i < 5; i++) await scrollToEnd();
    expect(rows()).toEqual(twelve.map(({ permlink }) => permlink));

    showNewRows(view);
    expect(rows()).toEqual(ranking.map(({ permlink }) => permlink));
  });

  it.runIf(isRanking)("reloads as deep as the reader has come meanwhile", async () => {
    ranking = twelve;
    const view = await start();
    let open = () => {};
    gate = new Promise((r) => (open = r));
    await reload();
    gate = null;
    await scrollToEnd();
    expect(rows()).toHaveLength(6);
    await act(async () => open());

    ranking = [p1, p2, p3, p4, climber, p5, p6, ...others];
    await reload();
    expect(newRowsButton(view)).not.toBeNull();
  });

  it.runIf(isRanking)("reads no page more when a post comes twice in one reload", async () => {
    ranking = twelve;
    await start();
    await scrollToEnd();
    vi.mocked(getPostsRankedQueryOptions).mockImplementation(
      (contentType, _author, permlink, limit) => {
        // The last post of the first page climbs before the second one is read.
        ranking = permlink ? [p3, p1, p2, p4, p5, p6, ...others] : twelve;
        return options(contentType, permlink, limit);
      }
    );
    const asked = requests.length;
    await reload();
    expect(requests.slice(asked)).toEqual([`${sort}:start`, `${sort}:p3`]);
  });

  it.runIf(!isRanking)(
    "goes on after a deleted last post although an answer for other content comes late",
    async () => {
      ranking = twelve;
      const view = await start();
      let open = () => {};
      gate = new Promise((r) => (open = r));
      await scrollToEnd();
      gate = null;

      view.rerender(column("comments"));
      await waitFor(() => expect(rows()).toHaveLength(3));
      expect(requests.at(-1)).toBe("comments:start");
      await scrollToEnd();
      expect(rows()).toHaveLength(6);
      ranking = twelve.filter(({ permlink }) => permlink !== "p6");
      await scrollToEnd();
      await act(async () => open());
      await reload();
      for (let i = 0; i < 3; i++) await scrollToEnd();
      expect(rows()).toEqual(twelve.map(({ permlink }) => permlink));
    }
  );

  it.runIf(!isRanking)(
    "reads one page with a reload, and all of them once when a loaded post is missing",
    async () => {
      ranking = twelve;
      await start();
      await scrollToEnd();
      await scrollToEnd();
      const asked = requests.length;
      ranking = [post("breaking", 30), ...twelve];
      await reload();
      expect(requests.slice(asked)).toEqual([`${sort}:start`]);
      // It can have moved down.
      ranking = [post("breaking", 30), p1, p3, p4, p5, p6, ...others];
      await reload();
      await reload();
      expect(requests.slice(asked + 1)).toEqual([
        ...["start", "p3", "p6", "p9"].map((since) => `${sort}:${since}`),
        `${sort}:start`
      ]);
    }
  );

  it("keeps a page that comes while a reload is on its way", async () => {
    ranking = twelve.slice(0, 5);
    const view = await start();
    let open = () => {};
    gate = new Promise((r) => (open = r));
    await reload();
    gate = null;
    await scrollToEnd();
    await scrollToEnd();
    expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
    await act(async () => open());

    ranking = [post("breaking", 30), ...ranking];
    await reload();
    showNewRows(view);
    for (let i = 0; i < 3; i++) await scrollToEnd();
    expect(rows()).toEqual(ranking.map(({ permlink }) => permlink));
  });

  it.runIf(isRanking)(
    "goes on when the last loaded post has climbed and only loaded ones follow it",
    async () => {
      ranking = twelve;
      await start();
      await scrollToEnd();
      ranking = [p1, p6, p2, p3, p4, p5, ...others];
      for (let i = 0; i < 4; i++) await scrollToEnd();
      expect(rows()).toEqual(twelve.map(({ permlink }) => permlink));
      expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
    }
  );

  it.each([
    ["goes on", twelve.slice(0, 9)],
    ["ends", twelve.slice(0, 6)],
    ["ends, with less than a page left", twelve.slice(0, 2)]
  ])("%s after a reload when the last loaded post was deleted", async (_case, all) => {
    ranking = all;
    const view = await start();
    if (all.length > 3) await scrollToEnd();
    const last = rows().at(-1);
    ranking = all.filter(({ permlink }) => permlink !== last);
    await scrollToEnd();
    await reload();
    for (let i = 0; i < 3; i++) await scrollToEnd();
    expect(rows()).toEqual(all.map(({ permlink }) => permlink));
    expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();

    ranking = [post("breaking", 30), ...ranking];
    await reload();
    showNewRows(view);
    for (let i = 0; i < 3; i++) await scrollToEnd();
    expect(rows()).toEqual(ranking.map(({ permlink }) => permlink));
  });

  it("offers new posts while the page below the loaded ones cannot be read, and goes on later", async () => {
    ranking = twelve;
    const view = await start();
    await scrollToEnd();
    unreadable = "p8";
    await scrollToEnd();
    ranking = [post("breaking", 30), ...twelve];
    await reload();
    expect(newRowsButton(view)).not.toBeNull();

    unreadable = undefined;
    await reload();
    for (let i = 0; i < 5; i++) await scrollToEnd();
    expect(rows()).toEqual(twelve.map(({ permlink }) => permlink));
  });

  it.runIf(!isRanking)(
    "reads all pages with the reload after a failed one, and one with the next",
    async () => {
      await start();
      await scrollToEnd();
      isDown = true;
      await scrollToEnd();
      isDown = false;
      await reload();
      expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
      const asked = requests.length;
      await reload();
      expect(requests.slice(asked)).toEqual([`${sort}:start`]);
    }
  );

  it.runIf(isRanking)("still ends while a reload looks for more", async () => {
    await start();
    await scrollToEnd();
    await scrollToEnd();
    let open = () => {};
    const slow = new Promise<void>((r) => (open = r));
    vi.mocked(getPostsRankedQueryOptions).mockImplementation(
      (contentType, _author, permlink, limit) => {
        if (permlink === "fifth") gate = slow;
        return options(contentType, permlink, limit);
      }
    );
    await reload();
    expect(requests.at(-1)).toBe(`${sort}:fifth`);
    expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
    await act(async () => open());
    expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
  });

  it.runIf(isRanking)(
    "shows a post once that has fallen into the next page while a new one waits",
    async () => {
      ranking = twelve;
      const view = await start();
      const breaking = post("breaking", 30);
      ranking = [breaking, ...twelve];
      await reload();
      ranking = [breaking, p2, p3, p1, p4, p5, p6, ...others];
      await scrollToEnd();
      showNewRows(view);
      expect(rows()).toEqual(["breaking", "p1", "p2", "p3", "p4"]);
    }
  );

  it.runIf(isRanking)(
    "finds a post that has fallen below the one that was last a moment ago",
    async () => {
      ranking = twelve;
      const view = await start();
      for (let i = 0; i < 5; i++) await scrollToEnd();
      expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();

      ranking = [p1, p2, post("climber", 1), p4, p5, p6, ...others, p3];
      await reload();
      showNewRows(view);
      for (let i = 0; i < 5; i++) await scrollToEnd();
      expect(rows()).toEqual(ranking.map(({ permlink }) => permlink));
    }
  );

  it.runIf(isRanking)(
    "does not go on for a row at the top that has fallen to the end of the list",
    async () => {
      ranking = twelve;
      await start();
      ranking = [...twelve.slice(1, 4), twelve[0], ...twelve.slice(4)];
      await reload();
      await scrollToEnd();
      const asked = requests.length;
      await act(async () => void fireEvent.click(screen.getAllByTestId("row")[0]));
      expect(requests).toHaveLength(asked);
    }
  );

  it.runIf(isRanking)(
    "keeps every post when a reload finds another order after the end was reached",
    async () => {
      const view = await start();
      for (let i = 0; i < 3; i++) await scrollToEnd();
      expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
      const [top, newest, oldest, fourth, fifth] = ranking;
      ranking = [top, newest, fifth, oldest, fourth];
      await reload();
      ranking = [post("breaking", 21), ...ranking];
      await reload();
      showNewRows(view);
      for (let i = 0; i < 3; i++) await scrollToEnd();
      expect(rows()).toEqual(["breaking", "top", "newest", "fifth", "oldest", "fourth"]);
    }
  );

  it("starts over when a reload has nothing in common with the list", async () => {
    const view = await start();
    ranking = ["a", "b", "c", "d"].map((p, i) => post(p, 25 - i));
    await reload();
    showNewRows(view);
    expect(rows()).toEqual(["a", "b", "c"]);
    await scrollToEnd();
    expect(rows()).toEqual(["a", "b", "c", "d"]);
  });

  it("is empty when a reload finds nothing, and fills again", async () => {
    await start();
    ranking = [];
    await reload();
    expect(rows()).toEqual([]);
    expect(screen.getByText("decks.columns.no-content")).toBeTruthy();

    ranking = [post("again", 21)];
    await reload();
    expect(rows()).toEqual(["again"]);
  });

  it("does not say it is loading below rows that wait to be replaced", async () => {
    const view = await start();
    expect(screen.getByText("decks.columns.infinite-loading")).toBeTruthy();

    ranking = ["a", "b", "c", "d"].map((p, i) => post(p, 25 - i));
    await reload();
    expect(rows()).toEqual(["top", "newest", "oldest"]);
    expect(screen.queryByText("decks.columns.infinite-loading")).toBeNull();

    showNewRows(view);
    expect(screen.getByText("decks.columns.infinite-loading")).toBeTruthy();
  });

  it("drops an older page that answers after the list has started over", async () => {
    const view = await start();
    let open = () => {};
    gate = new Promise((r) => (open = r));
    await scrollToEnd();
    gate = null;
    ranking = ["a", "b", "c", "d"].map((p, i) => post(p, 25 - i));
    await reload();
    await act(async () => open());

    showNewRows(view);
    expect(rows()).toEqual(["a", "b", "c"]);
    await scrollToEnd();
    expect(rows()).toEqual(["a", "b", "c", "d"]);
  });

  it("shows the picked content when it was read a moment ago", async () => {
    let pick: (contentType: string) => void = () => {};
    const Column = () => {
      const [contentType, setContentType] = React.useState(sort);
      pick = setContentType;
      return column(contentType);
    };
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } }
    });
    renderWithQueryClient(<Column />, { queryClient });
    await waitFor(() => expect(rows()).toEqual(["top", "newest", "oldest"]));

    // As in a browser: act() would draw every step on its own.
    const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    environment.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      ranking = [post("created-1", 5)];
      pick("created");
      await vi.waitFor(() => expect(rows()).toEqual(["created-1"]));
      pick(sort);
      await vi.waitFor(() => expect(rows()).toEqual(["top", "newest", "oldest"]));
    } finally {
      environment.IS_REACT_ACT_ENVIRONMENT = true;
    }
  });

  it("drops an answer for the content that was picked before", async () => {
    let open = () => {};
    const view = await start();
    gate = new Promise((r) => (open = r));
    view.rerender(column("hot"));
    await waitFor(() => expect(requests.at(-1)).toBe("hot:start"));

    gate = null;
    ranking = [post("created-1", 5)];
    view.rerender(column("created"));
    await waitFor(() => expect(rows()).toEqual(["created-1"]));
    await act(async () => open());
    expect(rows()).toEqual(["created-1"]);
    expect(newRowsButton(view)).toBeNull();
  });
});

it("does not read a long list by date again as a whole when one of its posts is gone", async () => {
  ranking = Array.from({ length: 300 }, (_, i) => post(`p${i}`, 28));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(
    () => useFeedRows("feed", (since: Entry | undefined) => options("posts", since?.permlink, 50)),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      )
    }
  );
  for (const length of [50, 100, 150, 200, 250]) {
    await waitFor(() => expect(result.current.rows).toHaveLength(length));
    if (length < 250) await act(async () => result.current.loadNextPage());
  }

  const asked = requests.length;
  ranking = ranking.filter(({ permlink }) => permlink !== "p1");
  await act(async () => await result.current.reload());
  expect(requests.slice(asked)).toEqual(["posts:start", "posts:p50"]);
  expect(result.current.rows.map(({ permlink }) => permlink)).toEqual(
    ranking.slice(0, 249).map(({ permlink }) => permlink)
  );
});

describe("community column: a reload", () => {
  const start = async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } }
    });
    const view = renderWithQueryClient(columns.community("created"), { queryClient });
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
    return view;
  };

  it("leaves no gap although the pinned post is in every answer", async () => {
    const pinned = post("p1", 1, true);
    const known = [post("a", 5), post("b", 4), post("c", 3)];
    ranking = [pinned, ...known];
    const view = await start();
    expect(rows()).toEqual(["a", "b"]);

    ranking = [pinned, ...["n5", "n4", "n3", "n2", "n1"].map((p, i) => post(p, 25 - i)), ...known];
    await reload();
    showNewRows(view);
    await scrollToEnd();
    await scrollToEnd();
    expect(rows()).toEqual(["n5", "n4", "n3", "n2", "n1", "a", "b", "c"]);
  });

  it("reads one page, however many are loaded, and finds a post that is pinned no longer", async () => {
    const [a, b, c, d, e, f, g, h] = ["a", "b", "c", "d", "e", "f", "g", "h"].map((p, i) =>
      post(p, 25 - i)
    );
    ranking = [post("old", 1, true), a, b, c, d, e, f, g, h];
    const view = await start();
    await scrollToEnd();
    await scrollToEnd();
    const asked = requests.length;
    await reload();
    expect(requests.slice(asked)).toEqual(["created:start"]);

    ranking = [a, b, c, d, e, post("old", 20), f, g, h];
    await reload();
    showNewRows(view);
    for (let i = 0; i < 3; i++) await scrollToEnd();
    expect(rows()).toEqual(["a", "b", "c", "d", "e", "old", "f", "g", "h"]);
  });

  it("finds two posts that are pinned no longer when the first one ends the page now", async () => {
    const [a, b, c, d, e, f] = ["a", "b", "c", "d", "e", "f"].map((p, i) => post(p, 25 - i));
    const [old, older] = [post("old", 22), post("older", 1)].map(
      (p) => ({ ...p, stats: { is_pinned: true } }) as Entry
    );
    ranking = [old, older, a, b, c, d, e, f];
    const view = await start();
    await scrollToEnd();
    ranking = [a, b, post("old", 23), c, d, e, f, post("older", 1)];
    await reload();
    showNewRows(view);
    for (let i = 0; i < 4; i++) await scrollToEnd();
    expect(rows()).toEqual(["a", "b", "old", "c", "d", "e", "f", "older"]);
  });

  it("is empty when only the pinned post is left", async () => {
    const pinned = post("p1", 1, true);
    ranking = [pinned, post("a", 5)];
    await start();
    ranking = [pinned];
    await reload();
    expect(rows()).toEqual([]);
  });

  it("shows what is new below a page of pinned posts", async () => {
    const pinned = [post("p1", 1, true), post("p2", 2, true), post("p3", 3, true)];
    ranking = [...pinned, post("first", 4)];
    const view = await start();

    ranking = [...pinned, post("new", 5), post("first", 4)];
    await reload();
    showNewRows(view);
    expect(rows()).toEqual(["new", "first"]);
  });
});

describe("community column", () => {
  it("leaves pinned posts out and does not stop at a page of them", async () => {
    ranking = [post("p1", 1, true), post("p2", 2, true), post("p3", 3, true), post("first", 4)];
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } }
    });
    renderWithQueryClient(columns.community("created"), { queryClient });

    await waitFor(() => expect(rows()).toEqual(["first"]));
    expect(requests).toEqual(["created:start", "created:p3"]);
  });
});

describe("trending column", () => {
  it("asks the server when it is opened with an old answer", async () => {
    const queryClient = makeQueryClient();
    queryClient.setQueryData(options("trending", "", 3).queryKey, [post("yesterday", 1)], {
      updatedAt: Date.now() - 120_000
    });
    renderWithQueryClient(<DeckTrendingColumn id="t" settings={{ updateIntervalMs: 60_000 }} />, {
      queryClient
    });
    await waitFor(() => expect(requests).toEqual(["trending:start"]));
  });

  it("asks once, and asks the server again on a reload", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } }
    });
    const view = renderWithQueryClient(
      <DeckTrendingColumn id="t" settings={{ updateIntervalMs: 60_000 }} />,
      { queryClient }
    );
    await waitFor(() => expect(rows()).toEqual(["top", "newest", "oldest"]));
    expect(requests).toEqual(["trending:start"]);

    ranking = [post("breaking", 21), ...ranking];
    await reload();
    expect(requests).toHaveLength(2);
    await waitFor(() => expect(newRowsButton(view)).not.toBeNull());
    showNewRows(view);
    expect(rows()).toEqual(["breaking", "top", "newest"]);
  });

  it.each([
    ["at the last rank", [post("top", 3), post("newest", 20), post("breaking", 21)]],
    ["below the one that was last", [post("oldest", 1), post("breaking", 21), post("top", 3)]]
  ])("lets a post that enters %s wait behind the button", async (_case, next) => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } }
    });
    const view = renderWithQueryClient(
      <DeckTrendingColumn id="t" settings={{ updateIntervalMs: 60_000 }} />,
      { queryClient }
    );
    await waitFor(() => expect(rows()).toEqual(["top", "newest", "oldest"]));

    ranking = next;
    await reload();
    await waitFor(() => expect(newRowsButton(view)).not.toBeNull());
    // The same order with other votes.
    ranking = next.map((entry) => ({ ...entry, children: 7 }));
    await reload();
    await act(() => new Promise((drawn) => setTimeout(drawn, 20)));
    expect(requests).toHaveLength(3);
    expect(newRowsButton(view)).not.toBeNull();
    expect(rows()).toEqual(["top", "newest", "oldest"]);
    showNewRows(view);
    expect(rows()).toEqual(next.map(({ permlink }) => permlink));
  });
});
