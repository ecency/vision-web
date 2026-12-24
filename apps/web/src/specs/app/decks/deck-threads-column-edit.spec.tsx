import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { getAccountPostsQueryOptions, getDiscussionQueryOptions } from "@ecency/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getQueryClient } from "@/core/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockEntry } from "@/specs/test-utils";
import type { Entry } from "@/entities";

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/features/shared", () => ({
  error: vi.fn(),
  AvailableCredits: () => null,
  UserAvatar: () => null,
  EcencySourceBadge: () => null,
  PostContentRenderer: ({ value }: any) => <p>{value}</p>,
  EntryMenu: () => null,
  EntryPayout: () => null,
  EntryStats: () => null,
  EntryTipBtn: () => null,
  EntryVoteBtn: () => null,
  EntryVotes: () => null
}));
vi.mock("@/features/shared/entry-translate/translate-chip", () => ({ TranslateChip: () => null }));
vi.mock("@/features/waves", async () => ({
  AVAILABLE_THREAD_HOSTS: ["peak.snaps"],
  ...(await vi.importActual<object>("@/features/waves/components/wave-actions"))
}));
vi.mock("@/app/publish/_hooks", () => ({ usePublishHandoffWriter: () => vi.fn() }));
vi.mock("@/app/decks/_components/columns/content-viewer", () => ({
  DeckThreadItemViewer: () => null
}));
vi.mock("@/app/decks/_components/columns/helpers", () => ({ InfiniteScrollLoader: () => null }));
vi.mock("@/app/decks/_components/deck-threads-form/deck-threads-form-manager", async () => ({
  DeckThreadsFormContext: (await import("react")).createContext({ create: h.create } as any)
}));
vi.mock("@/app/decks/_components/deck-threads-form/deck-threads-form-toolbar", () => ({
  DeckThreadsFormToolbar: () => null
}));
vi.mock("@/features/polls", async () => ({
  ...(await vi.importActual<object>("@/features/polls/hooks/polls-manager")),
  ...(await vi.importActual<object>("@/features/polls/hooks/use-entry-poll-extractor")),
  PollWidget: () => null
}));

import { ThreadItem } from "@/app/decks/_components/columns/deck-items";
import { DeckThreadEditItem } from "@/app/decks/_components/columns/deck-items/deck-thread-edit-item";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { DeckThreadsColumn } from "@/app/decks/_components/columns/deck-threads-column";
import { DeckThreadsManager } from "@/app/decks/_components/columns/deck-threads-manager";

(window as any).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
const h = vi.hoisted(() => ({ create: vi.fn(), height: undefined as number | undefined }));
vi.mock("react-resize-detector", async () => {
  const { useRef } = await import("react");
  return { useResizeDetector: () => ({ ref: useRef(null), height: h.height }) };
});
const container = mockEntry({
  author: "peak.snaps",
  permlink: "day",
  created: "2026-12-20T00:00:00"
});
const wave = (permlink: string, body: string) =>
  mockEntry({
    author: "alice",
    permlink,
    body,
    parent_author: "peak.snaps",
    parent_permlink: "day",
    created: "2026-12-20T01:00:00",
    updated: "2026-12-20T01:00:00"
  });

beforeEach(() => {
  h.create.mockReset();
  Element.prototype.scrollTo = vi.fn() as any;
  getQueryClient().clear();
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" } } as any);
  vi.mocked(getAccountPostsQueryOptions).mockImplementation(
    () => ({ queryKey: ["c"], queryFn: async () => [container] }) as any
  );
  vi.mocked(getDiscussionQueryOptions).mockImplementation(
    () =>
      ({
        queryKey: ["d"],
        queryFn: async () =>
          ({
            day: container,
            w1: wave("w1", "first wave"),
            w2: wave("w2", "second wave")
          }) as Record<string, Entry>
      }) as any
  );
});

describe("editing a wave in a deck column", () => {
  const open = async () => {
    const { container: root } = render(
      <QueryClientProvider client={getQueryClient()}>
        <DeckThreadsManager>
          <DeckThreadsColumn id="c" settings={{ host: "peak.snaps", updateIntervalMs: 60_000 }} />
        </DeckThreadsManager>
      </QueryClientProvider>
    );
    await waitFor(() => expect(screen.getByText("first wave")).toBeTruthy());
    const row = (body: string) => screen.getByText(body).closest(".thread-item")!;
    return {
      field: () => root.querySelector("textarea"),
      edit: (body: string) =>
        act(async () => {
          const buttons = Array.from(row(body).querySelectorAll("button, [role=button]"));
          fireEvent.click(buttons.find((b) => b.textContent === "decks.columns.edit-wave")!);
        }),
      type: (value: string) =>
        act(
          async () => void fireEvent.change(root.querySelector("textarea")!, { target: { value } })
        ),
      save: () =>
        act(
          async () => void fireEvent.click(root.querySelector(".deck-toolbar-threads-form-submit")!)
        ),
      isPending: (body: string) => row(body).classList.contains("pending")
    };
  };

  it("leaves the row usable when it is saved without a change", async () => {
    const column = await open();
    await column.edit("first wave");
    await column.save();
    expect(column.field()).toBeNull();
    expect(h.create).not.toHaveBeenCalled();
    expect(column.isPending("first wave")).toBe(false);
  });

  it("keeps the buttons of the row that was saved", async () => {
    h.create.mockImplementation(async (_host, body, entry) => ({ ...entry, body }));
    const column = await open();
    await column.edit("first wave");
    await column.type("first wave, fixed");
    await column.save();
    expect(column.field()).toBeNull();
    expect(column.isPending("first wave")).toBe(false);
    await column.edit("first wave");
    expect(column.field()).not.toBeNull();
  });

  // As the form does it: the row shows an edited wave from the entry cache.
  const publish = async (_host: unknown, body: string, entry: Entry) => {
    const edited = { ...entry, body, updated: "2026-12-24T01:00:00" } as Entry;
    getQueryClient().setQueryData(
      EcencyEntriesCacheManagement.getEntryQuery(edited).queryKey,
      edited
    );
    return edited;
  };

  it("starts a second edit from the first one, and can go back to the text of before", async () => {
    h.create.mockImplementation(publish as any);
    const column = await open();
    await column.edit("first wave");
    await column.type("first wave, fixed");
    await column.save();
    await column.edit("first wave, fixed");
    expect(column.field()?.value).toBe("first wave, fixed");
    await column.type("first wave");
    await column.save();
    expect(h.create.mock.calls.map(([, body]) => body)).toEqual([
      "first wave, fixed",
      "first wave"
    ]);
  });

  it("puts its form in the place of the row", async () => {
    const column = await open();
    const row = screen.getByText("first wave").closest(".thread-item")!;
    await column.edit("first wave");
    // The rows are a grid by a rule that wins over a plain `hidden`.
    expect(row.className).toContain("!hidden");
    expect(column.field()).not.toBeNull();
  });

  it("does not close the form of another wave with a late answer", async () => {
    let answer = () => {};
    h.create.mockImplementation(
      (_host, body, entry) => new Promise((done) => (answer = () => done({ ...entry, body })))
    );
    const column = await open();
    await column.edit("first wave");
    await column.type("first wave, fixed");
    await column.save();
    await column.edit("second wave");
    await column.type("second wave with a long new text");
    await act(async () => answer());

    expect(column.field()?.value).toBe("second wave with a long new text");
  });
});

it("the form of a wave is measured again when it grows", () => {
  const onResize = vi.fn();
  const form = () => (
    <QueryClientProvider client={getQueryClient()}>
      <DeckThreadEditItem
        entry={wave("w1", "text") as any}
        onSuccess={() => {}}
        onResize={onResize}
      />
    </QueryClientProvider>
  );
  h.height = 260;
  const { rerender } = render(form());
  const before = onResize.mock.calls.length;
  h.height = 420;
  rerender(form());
  expect(onResize).toHaveBeenCalledTimes(before + 1);
  h.height = undefined;
});

it("a wave is measured again when its content grows, for example when its picture arrives", () => {
  const onResize = vi.fn();
  const row = () => (
    <QueryClientProvider client={getQueryClient()}>
      <ThreadItem
        initialEntry={wave("w1", "with a picture") as any}
        onMounted={() => {}}
        onEntryView={() => {}}
        onResize={onResize}
      />
    </QueryClientProvider>
  );
  h.height = 84;
  const { rerender } = render(row());
  const before = onResize.mock.calls.length;
  h.height = 288;
  rerender(row());
  expect(onResize).toHaveBeenCalledTimes(before + 1);
  // Its form takes the place of the row.
  h.height = 0;
  rerender(row());
  expect(onResize).toHaveBeenCalledTimes(before + 2);
  rerender(row());
  expect(onResize).toHaveBeenCalledTimes(before + 2);
  h.height = undefined;
});
