import { screen, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { getTransactionsInfiniteQueryOptions } from "@ecency/sdk";
import React from "react";
import { expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getTransactionsInfiniteQueryOptions: vi.fn(),
  getDynamicPropsQueryOptions: () => ({ queryKey: ["props"], queryFn: async () => ({}) })
}));
vi.mock("@/features/shared", () => ({ error: vi.fn() }));
vi.mock("@/features/shared/transactions", () => ({
  TransactionRow: ({ transaction }: { transaction: { id: string } }) => (
    <b data-testid="row">{transaction.id}</b>
  )
}));
// The virtual list renders no rows without a layout.
vi.mock("react-virtualized", async () => ({
  ...(await vi.importActual<object>("react-virtualized")),
  AutoSizer: ({ children }: any) => children({ height: 5000, width: 400 })
}));
vi.mock("@/app/decks/_components/columns/deck-items", () => ({
  ShortListItemSkeleton: () => <i>loading</i>
}));

import { DeckWalletColumn } from "@/app/decks/_components/columns/deck-wallet-column";

const rows = () => screen.queryAllByTestId("row").map((row) => row.textContent);

it("shows only the kind of transactions that was picked, also when it was read a moment ago", async () => {
  vi.mocked(getTransactionsInfiniteQueryOptions).mockImplementation(
    (_username, _limit, group) =>
      ({
        queryKey: ["transactions", group],
        queryFn: async () => ({ entries: [{ id: `${group}-2` }, { id: `${group}-1` }] }),
        initialPageParam: null,
        getNextPageParam: () => undefined
      }) as any
  );
  const column = (contentType: string) => (
    <DeckWalletColumn
      id="w"
      settings={{ updateIntervalMs: 60_000, username: "alice", contentType }}
    />
  );
  const queryClient = new QueryClient({
    // The app's own setting: an answer is fresh for a minute.
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } }
  });
  const view = renderWithQueryClient(column("all"), { queryClient });
  await waitFor(() => expect(rows()).toEqual(["all-2", "all-1"]));

  view.rerender(column("transfers"));
  expect(rows()).toEqual([]);
  expect(screen.getAllByText("loading").length).toBeGreaterThan(0);
  await waitFor(() => expect(rows()).toEqual(["transfers-2", "transfers-1"]));

  view.rerender(column("all"));
  expect(rows()).toEqual(["all-2", "all-1"]);
  expect(view.container.querySelector(".new-coming-data.active")).toBeNull();
});
