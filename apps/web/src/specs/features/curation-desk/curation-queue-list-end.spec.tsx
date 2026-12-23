import { act, render, screen } from "@testing-library/react";
import React from "react";
import { expect, it, vi } from "vitest";
import { VirtuosoMockContext } from "react-virtuoso";

vi.mock("@/features/curation-desk/curation-queue-row", () => ({
  CurationQueueRow: ({ row }: { row: { post_id: number } }) => <p data-testid="row">{row.post_id}</p>
}));

import { CurationQueueList } from "@/features/curation-desk/curation-queue-list";

const fetchNextPage = vi.fn(async () => {});
const queue = (length: number, hasNextPage: boolean) => {
  const items = Array.from({ length }, (_, i) => ({ type: "row", key: `${i}`, row: { post_id: i } }));
  return (
    // Draws the list in jsdom: 12 rows fit below the 300 px that are on screen.
    <VirtuosoMockContext.Provider value={{ viewportHeight: 300, itemHeight: 100 }}>
      <CurationQueueList {...({ items, hasNextPage, fetchNextPage, onVisibleRows: vi.fn() } as any)} />
    </VirtuosoMockContext.Provider>
  );
};

/** The queue ended, and then its end was opened again by a post that joined it. */
async function reopen(length: number) {
  fetchNextPage.mockClear();
  const { rerender } = render(queue(length, false));
  await act(async () => {});
  expect(fetchNextPage).not.toHaveBeenCalled();
  rerender(queue(length, true));
  await act(async () => {});
}

it("loads what joined the queue for a reader who is at its end already", async () => {
  await reopen(5);
  expect(screen.getAllByTestId("row")).toHaveLength(5);
  expect(fetchNextPage).toHaveBeenCalledTimes(1);
});

it("waits for a reader who is further up", async () => {
  await reopen(200);
  expect(screen.getAllByTestId("row").length).toBeLessThan(200);
  expect(fetchNextPage).not.toHaveBeenCalled();
});
