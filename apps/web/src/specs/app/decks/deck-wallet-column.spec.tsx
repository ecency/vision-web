import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { getTransactionsInfiniteQueryOptions } from "@ecency/sdk";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getTransactionsInfiniteQueryOptions: vi.fn(),
  getDynamicPropsQueryOptions: () => ({ queryKey: ["props"], queryFn: async () => ({}) })
}));
vi.mock("@/features/shared", () => ({ error: vi.fn() }));
vi.mock("@/features/shared/transactions", () => ({
  TransactionRow: ({ transaction }: { transaction: { memo: string } }) => (
    <b data-testid="row">{transaction.memo}</b>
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

/** The newest first, as the SDK gives them: with a number and without an id. */
let history: Record<string, string[]>;
const transactions = (group: string) =>
  history[group].map((memo, i, all) => ({
    num: 1000 + all.length - i,
    type: group || "transfer",
    memo
  }));

const column = (contentType: string) => (
  <DeckWalletColumn id="w" settings={{ updateIntervalMs: 60_000, username: "alice", contentType }} />
);
const open = (contentType: string) =>
  renderWithQueryClient(column(contentType), {
    queryClient: new QueryClient({
      // The app's own setting: an answer is fresh for a minute.
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } }
    })
  });
const rows = () => screen.queryAllByTestId("row").map((row) => row.textContent);
const tops = () =>
  screen.queryAllByTestId("row").map((row) => row.closest<HTMLElement>(".virtual-list-item")!.style.top);

/** A row is as high as its memo is long. A browser measures it, jsdom has no layout. */
const withHeights = () =>
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return (this.textContent?.length ?? 0) * 10;
  });

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as any;
  history = { "": ["all-2", "all-1"], transfers: ["transfers-2", "transfers-1"] };
  vi.mocked(getTransactionsInfiniteQueryOptions).mockImplementation(
    (_username, _limit, group = "") =>
      ({
        queryKey: ["transactions", group],
        queryFn: async () => ({ entries: transactions(group) }),
        initialPageParam: null,
        getNextPageParam: () => undefined
      }) as any
  );
});
afterEach(() => void vi.restoreAllMocks());

it("shows only the kind of transactions that was picked, also when it was read a moment ago", async () => {
  const view = open("all");
  await waitFor(() => expect(rows()).toEqual(["all-2", "all-1"]));

  view.rerender(column("transfers"));
  expect(rows()).toEqual([]);
  expect(screen.getAllByText("loading").length).toBeGreaterThan(0);
  await waitFor(() => expect(rows()).toEqual(["transfers-2", "transfers-1"]));

  view.rerender(column("all"));
  expect(rows()).toEqual(["all-2", "all-1"]);
  expect(view.container.querySelector(".new-coming-data.active")).toBeNull();
});

it("offers a new transaction, and puts every row where it belongs", async () => {
  withHeights();
  history.transfers = ["five5", "ten1234567"];
  const view = open("transfers");
  await waitFor(() => expect(rows()).toEqual(["five5", "ten1234567"]));

  for (const memo of ["new", "newer67"]) {
    history.transfers = [memo, ...history.transfers];
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "decks.reload" })));
  }
  await waitFor(() => expect(view.container.querySelector(".new-coming-data.active")).not.toBeNull());
  expect(rows()).toEqual(["five5", "ten1234567"]);

  const button = view.container.querySelector<HTMLElement>(".new-coming-data.active")!;
  fireEvent.click(within(button).getByRole("button"));
  await waitFor(() => expect(rows()).toEqual(["newer67", "new", "five5", "ten1234567"]));
  await waitFor(() => expect(tops()).toEqual(["0px", "70px", "100px", "150px"]));
});

it("puts every row where it belongs when a kind that was shown before is picked again", async () => {
  withHeights();
  history = { interests: ["ten1234567", "five5"], transfers: ["one", "two"] };
  const view = open("interests");
  await waitFor(() => expect(tops()).toEqual(["0px", "100px"]));

  view.rerender(column("transfers"));
  await waitFor(() => expect(tops()).toEqual(["0px", "30px"]));
  view.rerender(column("interests"));
  await waitFor(() => expect(rows()).toEqual(["ten1234567", "five5"]));
  expect(tops()).toEqual(["0px", "100px"]);
});

it("lists everything for a column whose kind is not one of the history", async () => {
  open("balance");
  await waitFor(() => expect(rows()).toEqual(["all-2", "all-1"]));
});
