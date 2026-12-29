import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { getDiscussionsQueryOptions } from "@ecency/sdk";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";
import type { Entry, WaveEntry } from "@/entities";

vi.mock("@ecency/sdk", async () => await vi.importActual<object>("@ecency/sdk"));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/features/waves", async () => await vi.importActual<object>(
  "@/features/waves/hooks/use-wave-discussions-list"
));
vi.mock("@/app/decks/_components/columns/deck-items", () => ({
  DeckThreadItemSkeleton: () => null,
  // The row reads its count from the cached entry, as the real one does. A click opens its replies.
  ThreadItem: ({ initialEntry, onEntryView }: { initialEntry: WaveEntry; onEntryView: () => void }) => {
    const { data } = useQuery(EcencyEntriesCacheManagement.getEntryQuery<WaveEntry>(initialEntry));
    return (
      <button data-testid="row" onClick={onEntryView}>
        {`${data?.permlink}:${data?.children}`}
      </button>
    );
  }
}));
vi.mock("@/app/decks/_components/deck-threads-form", () => ({
  // Sends as the real form: its request counts the reply on the cached parent, then the viewer hears of it.
  DeckThreadsForm: ({ replySource, onSuccess }: { replySource: Entry; onSuccess: (e: Entry) => void }) => {
    const { addToRepliesCount } = EcencyEntriesCacheManagement.useUpdateRepliesCount();
    const send = () => {
      addToRepliesCount(1, replySource);
      onSuccess(comment(`new-to-${replySource.permlink}`, replySource.permlink, 0));
    };
    return <button onClick={send}>{`send to ${replySource.permlink}`}</button>;
  }
}));

import { DeckThreadItemViewer } from "@/app/decks/_components/columns/content-viewer/deck-thread-item-viewer";

// Replies are listed newest first.
const createdAt: Record<string, string> = { a: "2026-12-20T10:00:02", b: "2026-12-20T10:00:01" };
const comment = (permlink: string, parent: string, children: number, replies: string[] = []) =>
  mockEntry({
    created: createdAt[permlink] ?? "2026-12-20T11:00:00",
    author: "bob",
    permlink,
    parent_author: "bob",
    parent_permlink: parent,
    children,
    // The API names the replies of a comment, it does not nest them.
    replies: replies as any
  });

const wave = { ...comment("wave", "container", 3, ["bob/a", "bob/b"]), host: "ecency.waves" };
const rows = () => screen.getAllByTestId("row").map((row) => row.textContent);
let client: QueryClient;
const click = (text: string) => act(async () => void fireEvent.click(screen.getByText(text)));

beforeEach(() => {
  const queryClient = (client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } }
  }));
  queryClient.setQueryData<Entry[]>(getDiscussionsQueryOptions(wave as any).queryKey, [
    wave as Entry,
    comment("a", "wave", 1, ["bob/a1"]),
    comment("a1", "a", 0),
    comment("b", "wave", 0)
  ] as any);
  renderWithQueryClient(<DeckThreadItemViewer entry={wave as any} onClose={vi.fn()} />, {
    queryClient
  });
});

describe("the replies of a wave in decks", () => {
  it("are under the comment they answer", async () => {
    expect(rows()).toEqual(["wave:3", "a:1", "b:0"]);
    await click("a:1");
    expect(rows()).toEqual(["wave:3", "a:1", "a1:0", "b:0"]);
    await click("a:1");
    expect(rows()).toEqual(["wave:3", "a:1", "b:0"]);
  });

  it("are counted once when the reader adds one", async () => {
    await click("send to wave");
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect([...rows()].sort()).toEqual(["a:1", "b:0", "new-to-wave:0", "wave:4"]);
  });

  it("show one that the thread has by then only once, and keep one that it does not have", async () => {
    const { queryKey } = getDiscussionsQueryOptions(wave as any);
    const waiting = () =>
      client.getQueryData<Entry[]>(queryKey)!.filter((e) => e.permlink === "new-to-wave");
    await click("send to wave");
    // So the SDK keeps it when a node answers without it.
    expect(waiting().map((e) => e.is_optimistic)).toEqual([true]);
    client.setQueryData<Entry[]>(queryKey, (list) =>
      list!.map((e) => (e.permlink === "new-to-wave" ? { ...e, is_optimistic: undefined } : e))
    );
    await click("send to wave");
    expect(waiting().map((e) => e.is_optimistic)).toEqual([undefined]);
  });

  it("raise the count of everything above them", async () => {
    await click("a:1");
    await click("a1:0");
    await click("send to a1");
    await waitFor(() =>
      expect(rows()).toEqual(["wave:4", "a:2", "a1:1", "new-to-a1:0", "b:0"])
    );
  });
});
