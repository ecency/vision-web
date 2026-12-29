import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const user = vi.hoisted(() => ({ name: "tester" as string | undefined }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: user.name ? { username: user.name } : null })
}));

const { join, leave, list } = vi.hoisted(() => ({
  join: { isPending: false, mutateAsync: vi.fn() },
  leave: { isPending: false, mutateAsync: vi.fn() },
  list: vi.fn(async () => [] as unknown[])
}));

vi.mock("@/api/sdk-mutations", () => ({
  useSubscribeCommunityMutation: () => join,
  useUnsubscribeCommunityMutation: () => leave
}));

vi.mock("@/features/shared", () => ({
  LoginRequired: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>(
    "../../../../../../packages/sdk/src/modules/communities/types/subscription"
  )),
  getAccountSubscriptionsQueryOptions: (username?: string) => ({
    queryKey: ["accounts", "subscriptions", username],
    queryFn: list,
    enabled: !!username,
    staleTime: Infinity
  })
}));

import { SubscriptionBtn } from "@/app/communities/_components/subscription-btn";

const community = { name: "hive-2", title: "Two" } as Parameters<typeof SubscriptionBtn>[0]["community"];

function renderWith(cached: unknown) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(["accounts", "subscriptions", "tester"], cached);
  return render(
    <QueryClientProvider client={queryClient}>
      <SubscriptionBtn community={community} />
    </QueryClientProvider>
  );
}

describe("SubscriptionBtn", () => {
  it("renders when the cached subscriptions hold a null row", () => {
    expect(() => renderWith([null, ["hive-1", "One", "guest", ""]])).not.toThrow();
    expect(screen.getByRole("button")).toHaveTextContent("community.subscribe");
  });

  it("still sees a joined community among unusable rows", () => {
    renderWith([null, "hive-1", ["hive-2", "Two", "guest", ""]]);
    expect(screen.getByRole("button")).toHaveTextContent("community.subscribed");
  });
});

describe("joining and leaving", () => {
  beforeEach(() => {
    user.name = "tester";
    for (const mock of [list, join.mutateAsync, leave.mutateAsync]) mock.mockReset();
  });
  const key = ["accounts", "subscriptions", "tester"];
  const deferred = () => {
    let done!: (value?: any) => void;
    let fail!: (error: Error) => void;
    const promise = new Promise<any>((resolve, reject) => ([done, fail] = [resolve, reject]));
    return { promise, done, fail };
  };
  const open = (...names: string[]) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = (shown: string[]) => (
      <QueryClientProvider client={queryClient}>
        {names.slice(0, shown.length).map((name, i) => (
          <div key={name} data-testid={name}>
            <SubscriptionBtn community={{ ...community, name: shown[i], title: shown[i] }} />
          </div>
        ))}
      </QueryClientProvider>
    );
    const { rerender } = render(page(names));
    return {
      queryClient,
      /** the same buttons, for other communities or another account */
      again: (shown = names) => rerender(page(shown)),
      click: (name: string) =>
        act(async () => void fireEvent.click(screen.getByTestId(name).querySelector("button")!)),
      joined: () => (queryClient.getQueryData<any[]>(key) ?? []).map(([name]) => name),
      rows: () => queryClient.getQueryData<any[]>(key)
    };
  };
  const rows = [
    ["hive-1", "One", "guest", ""],
    ["hive-3", "Three", "mod", "Helper"]
  ];

  it("keeps the other communities when the list arrives after the click", async () => {
    const [loading, sending] = [deferred(), deferred()];
    list.mockReturnValueOnce(loading.promise);
    join.mutateAsync.mockReturnValueOnce(sending.promise);
    const page = open("hive-2");
    await page.click("hive-2");
    await act(async () => loading.done(rows));
    await act(async () => sending.done());
    expect(page.joined()).toEqual(["hive-1", "hive-3", "hive-2"]);
  });

  it("keeps the other communities when it is sent before the list has arrived", async () => {
    const loading = deferred();
    list.mockReturnValueOnce(loading.promise);
    join.mutateAsync.mockResolvedValueOnce(undefined);
    const page = open("hive-2");
    await page.click("hive-2");
    await act(async () => loading.done(rows));
    expect(page.joined()).toEqual(["hive-1", "hive-3", "hive-2"]);
  });

  it("lets two be joined at once, whichever ends first and whichever fails", async () => {
    list.mockResolvedValueOnce(rows);
    const [first, second] = [deferred(), deferred()];
    join.mutateAsync.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const page = open("hive-2", "hive-4");
    await act(async () => {});
    await page.click("hive-2");
    await page.click("hive-4");
    await act(async () => second.done());
    await act(async () => first.fail(new Error("no")));
    expect(page.joined()).toEqual(["hive-1", "hive-3", "hive-4"]);
  });

  // The SDK reads the list again before it says that it is done, and a node may not have the change.
  const sendAndReadAgain = (fails: string[] = []) => async (client: QueryClient, name: string) => {
    if (fails.includes(name)) throw new Error("no");
    await client.invalidateQueries({ queryKey: key });
  };
  const openWithSdk = (names: string[], fails?: string[]) => {
    const page = open(...names);
    const send = sendAndReadAgain(fails);
    for (const mutation of [join, leave]) {
      mutation.mutateAsync.mockImplementation(({ community }: { community: string }) =>
        send(page.queryClient, community)
      );
    }
    return page;
  };
  const labels = (...names: string[]) => names.map((name) => screen.getByTestId(name).textContent);

  it("keeps the first of two when the node has neither yet", async () => {
    list.mockResolvedValue(rows);
    const page = openWithSdk(["hive-2", "hive-4", "hive-1"]);
    await act(async () => {});
    await page.click("hive-2");
    await page.click("hive-4");
    await page.click("hive-1");
    expect(labels("hive-2", "hive-4", "hive-1")).toEqual([
      "community.subscribed",
      "community.subscribed",
      "community.subscribe"
    ]);
    // Changed its mind.
    await page.click("hive-2");
    await page.click("hive-1");
    expect(page.joined()).toEqual(["hive-1", "hive-3", "hive-4"]);
  });

  it("does not hold on to one that was refused, nor to an old change", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    list.mockResolvedValue(rows);
    const page = openWithSdk(["hive-2", "hive-4", "hive-5"], ["hive-4"]);
    await act(async () => {});
    await page.click("hive-2");
    await page.click("hive-4");
    expect(page.joined()).toEqual(["hive-1", "hive-3", "hive-2"]);
    // Left somewhere else since.
    vi.setSystemTime(Date.now() + 60_000);
    await page.click("hive-5");
    expect(page.joined()).toEqual(["hive-1", "hive-3", "hive-5"]);
    vi.useRealTimers();
  });

  it("stays joined when the list is read again and the node does not have it yet", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    list.mockResolvedValue(rows);
    join.mutateAsync.mockResolvedValue(undefined);
    const page = open("hive-2", "hive-4");
    await act(async () => {});
    await page.click("hive-2");
    await page.click("hive-4");
    const readAgainAfter = async (ms: number) => {
      vi.setSystemTime(Date.now() + ms);
      await act(async () => void (await page.queryClient.invalidateQueries({ queryKey: key })));
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    };
    await readAgainAfter(4000);
    expect(labels("hive-2", "hive-4")).toEqual(["community.subscribed", "community.subscribed"]);
    // Nothing reads the list again for a while, and the page is drawn again.
    vi.setSystemTime(Date.now() + 60_000);
    page.again();
    expect(labels("hive-2", "hive-4")).toEqual(["community.subscribed", "community.subscribed"]);
    // A node has it by then, so what it says counts.
    await readAgainAfter(1000);
    expect(labels("hive-2", "hive-4")).toEqual(["community.subscribe", "community.subscribe"]);
    // Also later, when there is no list to be had.
    list.mockRejectedValue(new Error("no node"));
    page.queryClient.removeQueries({ queryKey: key });
    page.again([]);
    page.again();
    await act(async () => {});
    expect(labels("hive-2", "hive-4")).toEqual(["community.subscribe", "community.subscribe"]);
    vi.useRealTimers();
  });

  it.each([
    ["joined", "hive-2", join, [["hive-2", "Two", "guest", ""]], []],
    ["left", "hive-2", leave, [], [["hive-2", "Two", "guest", ""]]]
  ])("reads the list again when it lacks that one was %s: others show it as it is", async (_, name, action, now, before) => {
    vi.useFakeTimers();
    list.mockResolvedValue([...rows, ...before]);
    action.mutateAsync.mockResolvedValue(undefined);
    const page = open(name);
    const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    await pass(20);
    await page.click(name);
    await pass(4000);
    // The SDK reads it after a block, from a node that is behind.
    await act(async () => void (await page.queryClient.invalidateQueries({ queryKey: key })));
    await pass(20);
    expect(page.rows()).toEqual([...rows, ...before]);

    // Also when the button is gone by then.
    page.again([]);
    list.mockResolvedValue([...rows, ...now]);
    await pass(15_000);
    expect(page.rows()).toEqual([...rows, ...now]);

    const reads = list.mock.calls.length;
    await pass(60_000);
    expect(list).toHaveBeenCalledTimes(reads);
    vi.useRealTimers();
  });

  it("does not read the list again when it has the change", async () => {
    vi.useFakeTimers();
    list.mockResolvedValue(rows);
    join.mutateAsync.mockResolvedValue(undefined);
    const page = open("hive-2");
    const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    await pass(20);
    await page.click("hive-2");
    await pass(60_000);
    expect(list).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("believes the list again after a change that failed: the chain may have it", async () => {
    list.mockResolvedValue(rows);
    join.mutateAsync.mockRejectedValue(new Error("no answer in time"));
    const page = open("hive-2");
    await act(async () => {});
    await page.click("hive-2");
    expect(labels("hive-2")).toEqual(["community.subscribe"]);
    list.mockResolvedValue([...rows, ["hive-2", "Two", "guest", ""]]);
    await act(async () => void (await page.queryClient.invalidateQueries({ queryKey: key })));
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(labels("hive-2")).toEqual(["community.subscribed"]);
  });

  it("shows that it was joined when the list can not be read", async () => {
    list.mockRejectedValue(new Error("no node"));
    join.mutateAsync.mockResolvedValue(undefined);
    const page = open("hive-2");
    await act(async () => {});
    await page.click("hive-2");
    expect(labels("hive-2")).toEqual(["community.subscribed"]);
    expect(page.rows()).toBeUndefined();

    // Only there, and only for the one who joined.
    page.again(["hive-9"]);
    expect(labels("hive-2")).toEqual(["community.subscribe"]);
    page.again();
    expect(labels("hive-2")).toEqual(["community.subscribed"]);
    for (const name of [undefined, "other"]) {
      user.name = name;
      page.again();
      expect(labels("hive-2")).toEqual(["community.subscribe"]);
    }
    // Also after another page.
    user.name = "tester";
    page.again([]);
    page.again();
    expect(labels("hive-2")).toEqual(["community.subscribed"]);
  });

  it("puts a community back as it was when leaving it fails", async () => {
    list.mockResolvedValueOnce(rows);
    leave.mutateAsync.mockRejectedValueOnce(new Error("no"));
    const page = open("hive-3");
    await act(async () => {});
    await page.click("hive-3");
    expect(page.rows()).toEqual(rows);
  });
});
