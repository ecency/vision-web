import { DeckGrid, DeckGridItem } from "../types";
import * as uuid from "uuid";

// A brand-new deck opens straight into the "add column" picker instead of a
// pre-filled feed. The picker (DeckAddColumn) is itself the guided empty state —
// it lists every column type with a description and, once a user picks one,
// replaces itself in place. Pairing this with the one-time onboarding modal
// (DecksOnboarding) teaches what a deck is without seeding arbitrary content.
// Built per deck: a column keeps its id when a type is picked, and two decks with
// one id in common would share that column's state.
export const createDefaultColumns = (): DeckGridItem[] => [
  {
    id: uuid.v4(),
    key: 1,
    type: "ac",
    settings: {}
  }
];

export const createDefaultDeck = (): DeckGrid => ({
  key: uuid.v4(),
  title: "Default",
  icon: "⭐️",
  storageType: "local",
  columns: createDefaultColumns()
});
