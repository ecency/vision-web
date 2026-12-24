import { vi } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "tester" } })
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
  const key = ["accounts", "subscriptions", "tester"];
  const deferred = () => {
    let done!: (value?: any) => void;
    let fail!: (error: Error) => void;
    const promise = new Promise<any>((resolve, reject) => ([done, fail] = [resolve, reject]));
    return { promise, done, fail };
  };
  const open = (...names: string[]) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        {names.map((name) => (
          <div key={name} data-testid={name}>
            <SubscriptionBtn community={{ ...community, name, title: name }} />
          </div>
        ))}
      </QueryClientProvider>
    );
    return {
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

  it("puts a community back as it was when leaving it fails", async () => {
    list.mockResolvedValueOnce(rows);
    leave.mutateAsync.mockRejectedValueOnce(new Error("no"));
    const page = open("hive-3");
    await act(async () => {});
    await page.click("hive-3");
    expect(page.rows()).toEqual(rows);
  });
});
