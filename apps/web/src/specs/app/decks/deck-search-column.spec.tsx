import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { search } from "@ecency/sdk";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  search: vi.fn()
}));
vi.mock("@/app/decks/_components/columns/content-viewer", () => ({ DeckPostViewer: () => null }));
vi.mock("@/app/decks/_components/columns/deck-column-settings/deck-search-column-settings", () => ({
  DeckSearchColumnSettings: () => null
}));
vi.mock("@/app/decks/_components/columns/deck-items", () => ({
  ListItemSkeleton: () => null,
  SearchListItem: ({ title, created }: { title: string; created: string }) => (
    <b data-testid="row">{`${title} of ${created}`}</b>
  )
}));

import { DeckSearchColumn } from "@/app/decks/_components/columns/deck-search-column";

const settings = (query: string) =>
  ({ query, updateIntervalMs: 60_000, date: "", hideLow: false }) as any;
const rows = () => screen.queryAllByTestId("row").map((row) => row.textContent);

beforeEach(() => {
  vi.mocked(search).mockReset().mockImplementation(async (query: string) => ({
    results: [{ id: 1, title: query.trim(), created_at: "2026-12-20T10:00:00" }]
  }) as any);
});

describe("search column", () => {
  it("searches once when it opens, and again when its settings change", async () => {
    const view = renderWithQueryClient(<DeckSearchColumn id="s" settings={settings("tea")} />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(search).toHaveBeenCalledTimes(1);

    view.rerender(<DeckSearchColumn id="s" settings={settings("coffee")} />);
    await waitFor(() => expect(rows()[0]).toContain("coffee"));
    await act(async () => {});
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("lets a new hit wait behind the button, also as the last one", async () => {
    const find = (...ids: number[]) =>
      // Another list each time, as in an answer of the server.
      vi.mocked(search).mockResolvedValue({
        results: ids.map((id) => ({ id, title: `hit ${id}`, created_at: "now" }))
      } as any);
    find(1, 2, 3);
    const view = renderWithQueryClient(<DeckSearchColumn id="s" settings={settings("tea")} />);
    await waitFor(() => expect(rows()).toHaveLength(3));

    for (let i = 0; i < 2; i++) {
      find(1, 2, 4);
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: "decks.reload" })));
      expect(rows()).toEqual(["hit 1 of now", "hit 2 of now", "hit 3 of now"]);
      expect(view.container.querySelector(".new-coming-data.active")).not.toBeNull();
    }
  });

  it("shows when a post was written", async () => {
    renderWithQueryClient(<DeckSearchColumn id="s" settings={settings("tea")} />);
    await waitFor(() => expect(rows()).toEqual(["tea of 2026-12-20T10:00:00"]));
  });
});
