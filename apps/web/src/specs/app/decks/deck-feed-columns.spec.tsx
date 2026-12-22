import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { getAccountPostsQueryOptions, getPostsRankedQueryOptions } from "@ecency/sdk";
import React, { useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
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

/** What the server lists, best first. The newest post is not the first one. */
let ranking: Entry[];
let requests: string[];
let gate: Promise<void> | null;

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
      const at = since ? ranking.findIndex((e) => e.permlink === since) + 1 : 0;
      if (since && !at) throw new Error(`Assert Exception:Post alice/${since} does not exist`);
      const page = ranking.slice(at, at + Number(limit));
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
  view.container.querySelector(".new-coming-data.active");

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as any;
  requests = [];
  gate = null;
  ranking = [post("top", 3), post("newest", 20), post("oldest", 1), post("fourth", 10), post("fifth", 12)];
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" } } as any);
  vi.mocked(getPostsRankedQueryOptions).mockImplementation(
    (sort, _author, permlink, limit) => options(sort, permlink, limit)
  );
  vi.mocked(getAccountPostsQueryOptions).mockImplementation(
    (_username, sort, _author, permlink, limit) => options(sort, permlink, limit)
  );
});

describe.each(Object.entries(columns))("%s column", (_, column) => {
  const start = async (contentType = "trending") => {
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
    expect(requests).toEqual(["trending:start"]);
  });

  it("goes on after the last row of the server until nothing follows", async () => {
    await start();
    await scrollToEnd();
    expect(requests).toEqual(["trending:start", "trending:oldest"]);
    expect(rows()).toEqual(["top", "newest", "oldest", "fourth", "fifth"]);

    await scrollToEnd();
    expect(requests.slice(2)).toEqual(["trending:fifth"]);
    expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
    const asked = requests.length;
    await scrollToEnd();
    expect(requests).toHaveLength(asked);
  });

  it("shows a post once when the ranking moved between two pages", async () => {
    await start();
    ranking = [post("fourth", 10), post("newest", 20), post("oldest", 1), post("top", 3), post("fifth", 12)];
    await scrollToEnd();
    expect(rows()).toEqual(["top", "newest", "oldest", "fifth"]);
  });

  it("asks the server on a reload, offers new posts and goes on from the last loaded one", async () => {
    const view = await start();
    await scrollToEnd();
    ranking = [post("breaking", 21), ...ranking, post("sixth", 2)];

    await reload();
    expect(requests.at(-1)).toBe("trending:start");
    expect(rows()).toEqual(["top", "newest", "oldest", "fourth", "fifth"]);

    fireEvent.click(within(newRowsButton(view) as HTMLElement).getByRole("button"));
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
    ["the first one has fallen", [...twelve.slice(1, 9), twelve[0], ...twelve.slice(9)]],
    ["the first one is gone", twelve.slice(1)],
    ["the last one is gone", twelve.filter(({ permlink }) => permlink !== "p3")]
  ])("shows every post once when a reload finds that %s", async (_case, next) => {
    ranking = twelve;
    await start();
    ranking = next;
    await reload();
    for (let i = 0; i < 5; i++) await scrollToEnd();
    expect(rows()).toEqual(twelve.map(({ permlink }) => permlink));
    expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
  });

  it("does not go on for a row at the top that has fallen to the end of the list", async () => {
    ranking = twelve;
    await start();
    ranking = [...twelve.slice(1, 4), twelve[0], ...twelve.slice(4)];
    await reload();
    await scrollToEnd();
    const asked = requests.length;
    await act(async () => void fireEvent.click(screen.getAllByTestId("row")[0]));
    expect(requests).toHaveLength(asked);
  });

  it("goes on after a reload that made the list shorter, also when its end was reached", async () => {
    const view = await start();
    for (let i = 0; i < 3; i++) await scrollToEnd();
    expect(screen.getByText("decks.columns.feed-end-reached")).toBeTruthy();
    const [top, newest, oldest, fourth, fifth] = ranking;
    ranking = [top, newest, fifth, oldest, fourth];
    await reload();
    ranking = [post("breaking", 21), ...ranking];
    await reload();
    fireEvent.click(within(newRowsButton(view) as HTMLElement).getByRole("button"));
    for (let i = 0; i < 3; i++) await scrollToEnd();
    expect(rows()).toEqual(["breaking", "top", "newest", "fifth", "oldest", "fourth"]);
  });

  it("starts over when a reload has nothing in common with the list", async () => {
    const view = await start();
    ranking = ["a", "b", "c", "d"].map((p, i) => post(p, 25 - i));
    await reload();
    fireEvent.click(within(newRowsButton(view) as HTMLElement).getByRole("button"));
    expect(rows()).toEqual(["a", "b", "c"]);
    await scrollToEnd();
    expect(rows()).toEqual(["a", "b", "c", "d"]);
  });

  it("does not say it is loading below rows that wait to be replaced", async () => {
    const view = await start();
    expect(screen.getByText("decks.columns.infinite-loading")).toBeTruthy();

    ranking = ["a", "b", "c", "d"].map((p, i) => post(p, 25 - i));
    await reload();
    expect(rows()).toEqual(["top", "newest", "oldest"]);
    expect(screen.queryByText("decks.columns.infinite-loading")).toBeNull();

    fireEvent.click(within(newRowsButton(view) as HTMLElement).getByRole("button"));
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

    fireEvent.click(within(newRowsButton(view) as HTMLElement).getByRole("button"));
    expect(rows()).toEqual(["a", "b", "c"]);
    await scrollToEnd();
    expect(rows()).toEqual(["a", "b", "c", "d"]);
  });

  it("shows the picked content when it was read a moment ago", async () => {
    let pick: (contentType: string) => void = () => {};
    const Column = () => {
      const [contentType, setContentType] = React.useState("trending");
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
      pick("trending");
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
    const hot = ranking;
    ranking = [post("created-1", 5)];
    view.rerender(column("created"));
    gate = null;
    await act(async () => open());

    expect(hot).not.toBe(ranking);
    await waitFor(() => expect(rows()).toEqual(["created-1"]));
  });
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
    fireEvent.click(within(newRowsButton(view) as HTMLElement).getByRole("button"));
    await scrollToEnd();
    await scrollToEnd();
    expect(rows()).toEqual(["n5", "n4", "n3", "n2", "n1", "a", "b", "c"]);
  });

  it("shows what is new below a page of pinned posts", async () => {
    const pinned = [post("p1", 1, true), post("p2", 2, true), post("p3", 3, true)];
    ranking = [...pinned, post("first", 4)];
    const view = await start();

    ranking = [...pinned, post("new", 5), post("first", 4)];
    await reload();
    fireEvent.click(within(newRowsButton(view) as HTMLElement).getByRole("button"));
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
    fireEvent.click(within(newRowsButton(view) as HTMLElement).getByRole("button"));
    expect(rows()).toEqual(["breaking", "top", "newest"]);
  });
});
