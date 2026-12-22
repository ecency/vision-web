import { act, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { entryKey, getPost, getPostQueryOptions, QueryKeys } from "@ecency/sdk";
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getQueryClient } from "@/core/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockEntry } from "@/specs/test-utils";
import type { Entry } from "@/entities";

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getPost: vi.fn(),
  getPostQueryOptions: vi.fn()
}));
vi.mock("@/features/shared", () => ({ EntryLink: () => <a>open</a> }));
vi.mock("@/features/waves", () => ({ AVAILABLE_THREAD_HOSTS: [] }));

import { DeckThreadsContext } from "@/app/decks/_components/columns/deck-threads-manager";
import { DeckThreadsCreatedRecently } from "@/app/decks/_components/deck-threads-form/deck-threads-created-recently";

/** What the chain has. The reader's own copy waits in the shared cache. */
let chain: Entry | undefined;
let ask: ReturnType<typeof vi.fn>;
const reload = vi.fn();

const posted = mockEntry({ author: "alice", permlink: "wave-1", post_id: "uuid" as any });
const confirmed = mockEntry({ author: "alice", permlink: "wave-1", post_id: 77 });
const cacheKey = QueryKeys.posts.entry(`/@${entryKey(posted)}`);

const Form = () => {
  const [lastEntry, setLastEntry] = useState<Entry | undefined>(posted);
  return <DeckThreadsCreatedRecently lastEntry={lastEntry} setLastEntry={setLastEntry} />;
};
const start = () =>
  render(
    <QueryClientProvider client={getQueryClient()}>
      <DeckThreadsContext.Provider value={{ reload } as any}>
        <Form />
      </DeckThreadsContext.Provider>
    </QueryClientProvider>
  );
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const pending = () => screen.queryByText("decks.threads-form.pending");
const created = () => screen.queryByText("decks.threads-form.successfully-created");

beforeEach(() => {
  vi.useFakeTimers();
  reload.mockClear();
  chain = undefined;
  ask = vi.fn(async () => chain);
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" } } as any);
  vi.mocked(getPost).mockImplementation(() => ask());
  vi.mocked(getPostQueryOptions).mockReturnValue({
    queryKey: cacheKey,
    queryFn: async () => (await ask()) ?? null
  } as any);
  getQueryClient().clear();
  getQueryClient().setQueryData(cacheKey, posted);
});

afterEach(() => vi.useRealTimers());

describe("a wave that was just posted", () => {
  it("stays pending while there is only the reader's own copy of it", async () => {
    start();
    await pass(9000);
    expect(reload).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledTimes(3);
    expect(pending()).toBeTruthy();
    expect(getQueryClient().getQueryData(cacheKey)).toBe(posted);
  });

  it("is reported once it is on the chain, and the columns reload once", async () => {
    start();
    await pass(3000);
    chain = confirmed;
    await pass(3000);
    expect(created()).toBeTruthy();
    await pass(4000);
    expect(reload).toHaveBeenCalledTimes(1);
    await pass(1000);
    expect(created()).toBeNull();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("is not asked for twice at a time, and an error does not end the check", async () => {
    let fail = (_: Error) => {};
    ask.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    start();
    await pass(9000);
    expect(ask).toHaveBeenCalledTimes(1);

    chain = confirmed;
    await act(async () => fail(new Error("offline")));
    await pass(3000);
    expect(created()).toBeTruthy();
  });

  it("does not take the next wave with it when it goes away", async () => {
    chain = confirmed;
    let post = (_: Entry) => {};
    const TwoWaves = () => {
      const [lastEntry, setLastEntry] = useState<Entry | undefined>(posted);
      post = setLastEntry;
      return <DeckThreadsCreatedRecently lastEntry={lastEntry} setLastEntry={setLastEntry} />;
    };
    render(<TwoWaves />, {
      wrapper: ({ children }) => (
        <QueryClientProvider client={getQueryClient()}>{children}</QueryClientProvider>
      )
    });
    await pass(3000);
    expect(created()).toBeTruthy();

    chain = undefined;
    act(() => post({ ...posted, permlink: "wave-2" }));
    await pass(6000);
    expect(pending()).toBeTruthy();
  });
});
