import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { getTrendingTagsWithStatsQueryOptions } from "@ecency/sdk";
import React from "react";
import { expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getTrendingTagsWithStatsQueryOptions: vi.fn()
}));
vi.mock("@/app/decks/_components/columns/content-viewer/deck-topics-content-viewer", () => ({
  DeckTopicsContentViewer: () => null
}));
// The virtual list renders no rows without a layout.
vi.mock("react-virtualized", async () => ({
  ...(await vi.importActual<object>("react-virtualized")),
  AutoSizer: ({ children }: any) => children({ height: 5000, width: 400 })
}));
vi.mock("@/app/decks/_components/columns/deck-items", () => ({
  ShortListItemSkeleton: () => <i>loading</i>,
  HotListItem: ({ entry }: { entry: { name: string } }) => <b data-testid="row">{entry.name}</b>
}));

import { DeckTopicsColumn } from "@/app/decks/_components/columns/deck-topics-column";

const topic = (name: string, comments: number) => ({ name, comments, top_posts: 0, trending: 0 });
const rows = () => screen.queryAllByTestId("row").map((row) => row.textContent);

it("asks the server on a reload and leaves the cached page in its own order", async () => {
  const page = [topic("quiet", 1), topic("busy", 9)];
  const queryFn = vi.fn(async () => page);
  vi.mocked(getTrendingTagsWithStatsQueryOptions).mockReturnValue({
    queryKey: ["topics"],
    queryFn,
    initialPageParam: "",
    getNextPageParam: () => undefined
  } as any);
  const queryClient = new QueryClient({
    // The app's own setting: an answer is fresh for a minute.
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } }
  });
  renderWithQueryClient(<DeckTopicsColumn id="t" settings={{ updateIntervalMs: 60_000 }} />, {
    queryClient
  });

  await waitFor(() => expect(rows()).toEqual(["busy", "quiet"]));
  expect(page.map(({ name }) => name)).toEqual(["quiet", "busy"]);

  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "decks.reload" })));
  expect(queryFn).toHaveBeenCalledTimes(2);
});
