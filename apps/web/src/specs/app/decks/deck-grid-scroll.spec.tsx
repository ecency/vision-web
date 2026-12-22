import { act, render } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import type { DeckGrid as Deck, DeckGridItem } from "@/app/decks/_components/types";

vi.mock("@/app/decks/_components/columns", () => ({
  DeckAddColumn: () => null,
  DeckUserColumn: () => null
}));
vi.mock("@/app/decks/_components/columns/deck-community-column", () => ({ DeckCommunityColumn: () => null }));
vi.mock("@/app/decks/_components/columns/deck-wallet-column", () => ({ DeckWalletColumn: () => null }));
vi.mock("@/app/decks/_components/columns/deck-notifications-column", () => ({ DeckNotificationsColumn: () => null }));
vi.mock("@/app/decks/_components/columns/deck-trending-column", () => ({ DeckTrendingColumn: () => null }));
vi.mock("@/app/decks/_components/columns/deck-topics-column", () => ({ DeckTopicsColumn: () => null }));
vi.mock("@/app/decks/_components/columns/deck-search-column", () => ({ DeckSearchColumn: () => null }));
vi.mock("@/app/decks/_components/columns/deck-threads-column", () => ({ DeckThreadsColumn: () => null }));
vi.mock("@/app/decks/_components/columns/deck-msf-column", () => ({ DeckMsfColumn: () => null }));
vi.mock("@/app/decks/_components/columns/deck-faq-column", () => ({ DeckFaqColumn: () => null }));
vi.mock("@/app/decks/_components/columns/deck-wallet-balance-column", () => ({ DeckWalletBalanceColumn: () => null }));
vi.mock("@/app/decks/_components/columns/deck-whats-new-column", () => ({ DeckWhatsNewColumn: () => null }));
vi.mock("@/features/shared", () => ({ error: vi.fn() }));

import { DeckGrid } from "@/app/decks/_components/deck-grid";
import { DeckGridContext, DeckManager } from "@/app/decks/_components/deck-manager";

const COLUMN_WIDTH = 400;
const column = (key: number): DeckGridItem => ({ id: `c${key}`, key, type: "faq", settings: {} });
const deck = (key: string, columns: DeckGridItem[]): Deck => ({
  key,
  title: key,
  storageType: "local",
  columns
});

describe("Decks: scrolling to a column", () => {
  let ctx: React.ContextType<typeof DeckGridContext>;
  const scrollTo = vi.fn();

  const start = async (...decks: Deck[]) => {
    localStorage.clear();
    localStorage.setItem("ecency_d", JSON.stringify({ decks }));
    vi.mocked(useActiveAccount).mockReturnValue({ activeUser: null, username: null } as any);
    render(
      <DeckManager>
        {(context) => {
          ctx = context;
          return <DeckGrid />;
        }}
      </DeckManager>
    );
    await act(async () => {});
  };

  beforeEach(() => {
    scrollTo.mockClear();
    Element.prototype.scrollTo = scrollTo as any;
    // The columns stand side by side in the scrolling row, which starts right of the toolbar.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const at = this.parentElement?.id === "draggable-container"
        ? Array.from(this.parentElement.children).indexOf(this)
        : 0;
      return { left: 72 + at * COLUMN_WIDTH, width: COLUMN_WIDTH } as DOMRect;
    });
  });

  it("goes to the picked column, whatever its key", async () => {
    await start(deck("one", [column(3), column(1), column(7)]));

    act(() => ctx.scrollTo(7));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 2 * COLUMN_WIDTH, behavior: "smooth" });
    act(() => ctx.scrollTo(3));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: "smooth" });
  });

  it("goes to a column that was added", async () => {
    await start(deck("one", [column(1), column(2)]));
    expect(scrollTo).not.toHaveBeenCalled();

    act(() => ctx.add({ key: ctx.getNextKey(), type: "faq", settings: {} }));
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 2 * COLUMN_WIDTH, behavior: "smooth" });
  });

  it("stays where it is when another deck is opened or a column is removed", async () => {
    await start(deck("one", [column(1)]), deck("two", [column(1), column(2), column(3)]));

    act(() => ctx.setActiveDeck("two"));
    act(() => ctx.deleteColumn("c3"));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
