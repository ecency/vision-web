import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { getAccountPostsQueryOptions, getDiscussionQueryOptions } from "@ecency/sdk";
import React, { useContext } from "react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { getQueryClient } from "@/core/react-query";
import { mockEntry } from "@/specs/test-utils";
import type { Entry } from "@/entities";

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/features/shared", () => ({ error: vi.fn() }));
vi.mock("@/features/waves", () => ({ AVAILABLE_THREAD_HOSTS: ["peak.snaps", "leothreads"] }));
vi.mock("@/app/decks/_components/columns/content-viewer", () => ({
  DeckThreadItemViewer: () => null
}));
vi.mock("@/app/decks/_components/columns/helpers", () => ({
  InfiniteScrollLoader: ({ isEndReached }: { isEndReached: boolean }) =>
    isEndReached ? <i>end</i> : null
}));
vi.mock("@/app/decks/_components/columns/deck-items", () => ({
  DeckThreadItemSkeleton: () => <i>loading</i>,
  DeckThreadEditItem: () => null,
  // A click stands for the row coming into view.
  ThreadItem: ({ initialEntry, onAppear }: { initialEntry: Entry; onAppear: () => void }) => (
    <button data-testid="row" onClick={onAppear}>
      {initialEntry.permlink}
    </button>
  )
}));

import { DeckThreadsColumn } from "@/app/decks/_components/columns/deck-threads-column";
import {
  DeckThreadsContext,
  DeckThreadsManager
} from "@/app/decks/_components/columns/deck-threads-manager";

/** The containers of each host, newest first, and the waves posted under each. */
let containers: Record<string, string[]>;
let waves: Record<string, Entry[]>;
let requests: string[];
/** Holds the answers with the containers back. */
let gate: Promise<void> | null;

/** Each a day older than the one before, as in `containers`. */
const container = (host: string, permlink: string) =>
  mockEntry({
    author: host,
    permlink,
    created: `2026-12-${20 - containers[host].indexOf(permlink)}T00:00:00`
  });
const wave = (host: string, parent: string, permlink: string, day: number) =>
  mockEntry({
    author: "alice",
    permlink,
    parent_author: host,
    parent_permlink: parent,
    created: `2026-12-${String(day).padStart(2, "0")}T00:00:00`
  });

const PostedWave = () => {
  const { reload } = useContext(DeckThreadsContext);
  return <button onClick={reload}>wave is on the chain</button>;
};

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 300))));
const start = async (host = "peak.snaps") => {
  const view = render(
    <QueryClientProvider client={getQueryClient()}>
      <DeckThreadsManager>
        <>
          <DeckThreadsColumn id="c" settings={{ host, updateIntervalMs: 60_000 }} />
          <PostedWave />
        </>
      </DeckThreadsManager>
    </QueryClientProvider>
  );
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  return view;
};
const rows = () => screen.queryAllByTestId("row").map((row) => row.textContent);
const scrollTo = async (permlink: string) => {
  await act(async () => void fireEvent.click(screen.getByText(permlink)));
};
const reload = async () => {
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "decks.reload" })));
};
const showNewRows = (view: { container: HTMLElement }) => {
  const newRows = view.container.querySelector<HTMLElement>(".new-coming-data.active");
  expect(newRows).not.toBeNull();
  fireEvent.click(within(newRows!).getByRole("button"));
};

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as any;
  getQueryClient().clear();
  requests = [];
  gate = null;
  containers = { "peak.snaps": ["day-2", "day-1"], leothreads: ["leo-1"] };
  waves = {
    "day-2": [wave("peak.snaps", "day-2", "b", 11), wave("peak.snaps", "day-2", "a", 10)],
    "day-1": [wave("peak.snaps", "day-1", "old", 5)],
    "leo-1": [wave("leothreads", "leo-1", "leo", 7)]
  };
  vi.mocked(getAccountPostsQueryOptions).mockImplementation(
    (host: any, _sort: any, _author: any, since: any) =>
      ({
        queryKey: ["containers", host, since],
        queryFn: async () => {
          requests.push(`${host}:${since || "newest"}`);
          const at = since ? containers[host].indexOf(since) + 1 : 0;
          const page = containers[host].slice(at, at + 1);
          if (gate) await gate;
          return page.map((permlink) => container(host, permlink));
        }
      }) as any
  );
  vi.mocked(getDiscussionQueryOptions).mockImplementation(
    (host: any, permlink: any) =>
      ({
        queryKey: ["discussion", host, permlink],
        queryFn: async () => {
          requests.push(`waves:${permlink}`);
          return Object.fromEntries(
            [container(host, permlink), ...waves[permlink]].map((e) => [e.permlink, e])
          );
        }
      }) as any
  );
});

describe("waves column", () => {
  it("reloads once from the server after a posted wave", async () => {
    const view = await start();
    expect(rows()).toEqual(["b", "a"]);
    await settle();
    requests = [];

    waves["day-2"] = [wave("peak.snaps", "day-2", "mine", 12), ...waves["day-2"]];
    fireEvent.click(screen.getByText("wave is on the chain"));
    await settle();

    expect(requests).toEqual(["peak.snaps:newest", "waves:day-2"]);
    showNewRows(view);
    expect(rows()).toEqual(["mine", "b", "a"]);
  });

  it("keeps the older rows on a reload and goes on below them", async () => {
    containers["peak.snaps"].push("day-0");
    waves["day-0"] = [wave("peak.snaps", "day-0", "older", 2)];
    const view = await start();
    await scrollTo("a");
    expect(rows()).toEqual(["b", "a", "old"]);

    waves["day-2"] = [wave("peak.snaps", "day-2", "fresh", 13), ...waves["day-2"]];
    await reload();
    expect(rows()).toEqual(["b", "a", "old"]);
    showNewRows(view);
    expect(rows()).toEqual(["fresh", "b", "a", "old"]);

    await scrollTo("old");
    expect(rows()).toEqual(["fresh", "b", "a", "old", "older"]);
  });

  it("leaves out a wave that was deleted, and keeps the older ones", async () => {
    const view = await start();
    await scrollTo("a");
    waves["day-2"] = [wave("peak.snaps", "day-2", "fresh", 13), waves["day-2"][1]];
    await reload();
    showNewRows(view);
    expect(rows()).toEqual(["fresh", "a", "old"]);
  });

  it("keeps its waves when a node has none", async () => {
    await start();
    containers["peak.snaps"] = [];
    await reload();
    expect(rows()).toEqual(["b", "a"]);
  });

  it("starts over when a reload has nothing in common with the list", async () => {
    const view = await start();
    containers["peak.snaps"].unshift("day-3");
    waves["day-3"] = [wave("peak.snaps", "day-3", "today", 20)];
    waves["day-2"] = [wave("peak.snaps", "day-2", "missed", 12), ...waves["day-2"]];
    await reload();
    showNewRows(view);
    expect(rows()).toEqual(["today"]);

    await act(async () => {
      // The page below was read before; its answer is a minute old by now.
      await getQueryClient().invalidateQueries({ refetchType: "none" });
    });
    await scrollTo("today");
    expect(rows()).toEqual(["today", "missed", "b", "a"]);
  });

  it("starts over only for the host whose list has a gap", async () => {
    const view = await start("all");
    expect(rows()).toEqual(["b", "a", "leo"]);
    containers["peak.snaps"].unshift("day-3");
    waves["day-3"] = [wave("peak.snaps", "day-3", "today", 20)];
    await reload();
    showNewRows(view);
    expect(rows()).toEqual(["today", "leo"]);
  });

  it("asks for the next page of a host until there is none", async () => {
    await start();
    await scrollTo("a");
    await scrollTo("old");
    expect(screen.getByText("end")).toBeTruthy();
    const asked = requests.length;
    await getQueryClient().invalidateQueries({ refetchType: "none" });
    await scrollTo("old");
    expect(requests).toHaveLength(asked);
  });

  it("goes on below a container whose only wave was posted late", async () => {
    containers["peak.snaps"].push("day-0");
    waves["day-2"] = [wave("peak.snaps", "day-2", "b", 14), wave("peak.snaps", "day-2", "a", 10)];
    waves["day-1"] = [wave("peak.snaps", "day-1", "late", 12)];
    waves["day-0"] = [wave("peak.snaps", "day-0", "older", 2)];
    const view = await start();
    await scrollTo("a");
    await scrollTo("a");
    expect(rows()).toEqual(["b", "a", "older"]);
    showNewRows(view);
    expect(rows()).toEqual(["b", "late", "a", "older"]);
  });

  it.each([
    ["peak.snaps", ["b"]],
    ["all", ["b", "leo"]]
  ])("goes on below when an older page has a late wave among others: %s", async (host, above) => {
    waves["day-2"] = [wave("peak.snaps", "day-2", "b", 14), wave("peak.snaps", "day-2", "a", 10)];
    waves["day-1"] = [wave("peak.snaps", "day-1", "late", 12), ...waves["day-1"]];
    waves["leo-1"] = [wave("leothreads", "leo-1", "leo", 13)];
    const view = await start(host);
    await scrollTo("a");
    expect(rows()).toEqual([...above, "a", "old"]);
    showNewRows(view);
    expect(rows()).toEqual([...above, "late", "a", "old"]);
  });

  it("goes on below when an older page has a wave that is newer than the first row", async () => {
    waves["day-1"] = [wave("peak.snaps", "day-1", "late", 15), ...waves["day-1"]];
    const view = await start();
    await scrollTo("a");
    expect(rows()).toEqual(["b", "a", "old"]);
    showNewRows(view);
    expect(rows()).toEqual(["late", "b", "a", "old"]);
  });

  it("keeps new waves behind their button while older ones load", async () => {
    const view = await start();
    waves["day-2"] = [wave("peak.snaps", "day-2", "fresh", 13), ...waves["day-2"]];
    await reload();
    await scrollTo("a");
    expect(rows()).toEqual(["b", "a", "old"]);
    showNewRows(view);
    expect(rows()).toEqual(["fresh", "b", "a", "old"]);
  });

  it("puts the next page of a host between the waves of the others", async () => {
    waves["day-1"] = [wave("peak.snaps", "day-1", "between", 8), ...waves["day-1"]];
    await start("all");
    await scrollTo("a");
    expect(rows()).toEqual(["b", "a", "between", "leo", "old"]);
  });

  it("drops an older page that answers after the list has started over", async () => {
    const view = await start();
    let open = () => {};
    gate = new Promise((r) => (open = r));
    await scrollTo("a");
    gate = null;
    containers["peak.snaps"].unshift("day-3");
    waves["day-3"] = [wave("peak.snaps", "day-3", "today", 20)];
    waves["day-2"] = [wave("peak.snaps", "day-2", "missed", 12), ...waves["day-2"]];
    fireEvent.click(screen.getByText("wave is on the chain"));
    await settle();
    await act(async () => open());

    expect(rows()).toEqual(["b", "a"]);
    showNewRows(view);
    expect(rows()).toEqual(["today"]);
  });

  it("goes on with the other hosts while a page of one cannot be read, and with each of them later", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    containers.leothreads = ["leo-1", "leo-2", "leo-3"];
    const older = {
      "day-1": waves["day-1"],
      "leo-3": [wave("leothreads", "leo-3", "leo-oldest", 2)]
    };
    waves["leo-2"] = [wave("leothreads", "leo-2", "leo-old", 3)];
    await start("all");
    waves["day-1"] = undefined as any;
    await scrollTo("a");
    await scrollTo("leo");
    expect(rows()).toEqual(["b", "a", "leo", "leo-old"]);
    await scrollTo("leo-old");

    Object.assign(waves, older);
    await waitFor(() => expect(rows()).toEqual(["b", "a", "leo", "old", "leo-old", "leo-oldest"]), {
      timeout: 4000
    });
  });

  it("waits before it asks again for a page that failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await start();
    const page = waves["day-1"];
    waves["day-1"] = undefined as any;
    await scrollTo("a");
    const asked = requests.length;
    await scrollTo("a");
    expect(requests).toHaveLength(asked);

    waves["day-1"] = page;
    await waitFor(() => expect(rows()).toEqual(["b", "a", "old"]), { timeout: 4000 });
  });

  it("asks for a page that failed at once after a reload", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await start();
    const page = waves["day-1"];
    waves["day-1"] = undefined as any;
    await scrollTo("a");
    waves["day-1"] = page;
    await reload();
    await scrollTo("a");
    expect(rows()).toEqual(["b", "a", "old"]);
  });

  it("does not ask again for a page that failed when it has been closed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { unmount } = await start();
    waves["day-1"] = undefined as any;
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    await scrollTo("a");
    unmount();
    const asked = requests.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(requests).toHaveLength(asked);
  });
});
