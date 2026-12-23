import { describe, expect, it } from "vitest";
import {
  createDefaultColumns,
  createDefaultDeck
} from "@/app/decks/_components/consts/default-layout.const";

describe("decks default layout", () => {
  it("opens a brand-new deck on the add-column picker with no seeded content", () => {
    // The picker ("ac") is the guided empty state; we must NOT pre-seed an
    // arbitrary feed (the old @ecency user column), which mis-taught new users
    // that Decks is a single feed page rather than a dashboard they build.
    expect(createDefaultColumns().map((c) => c.type)).toEqual(["ac"]);
  });

  it("wraps the empty columns in a local default deck", () => {
    const deck = createDefaultDeck();
    expect(deck.columns.map((c) => c.type)).toEqual(["ac"]);
    expect(deck.storageType).toBe("local");
  });
});
