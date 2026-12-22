import React, { JSX, useEffect, useState } from "react";
import { createDefaultDeck } from "./consts";
import { DeckGrid, DeckGridItem, DeckGrids } from "./types";
import * as uuid from "uuid";
import useLatest from "react-use/lib/useLatest";
import useLocalStorage from "react-use/lib/useLocalStorage";
import { createDeck, deleteDeck, getDecks, updateDeck } from "./deck-api";
import { get, PREFIX, set } from "@/utils/local-storage";
import { error } from "@/features/shared";
import i18next from "i18next";
import { useActiveAccount } from "@/core/hooks/use-active-account";

interface Context {
  layout: DeckGrid;
  decks: DeckGrids;
  activeDeck: string;
  isDecksLoading: boolean;
  add: (column: Omit<DeckGridItem, "id">) => void;
  reOrder: (originalIndex: number, nextIndex: number) => void;
  scrollTo: (key: DeckGridItem["key"]) => void;
  setActiveDeck: (key: string) => void;
  pushOrUpdateDeck: (deck: DeckGrid) => Promise<void>;
  removeDeck: (deck: DeckGrid) => Promise<void>;
  deleteColumn: (id: string) => void;
  updateColumnIntervalMs: (id: string, value: number) => void;
  getNextKey: () => number;
  updateColumnSpecificSettings: (id: string, settings: Partial<DeckGridItem["settings"]>) => void;
}

const noDeck = createDefaultDeck();

export const DeckGridContext = React.createContext<Context>({
  activeDeck: "",
  layout: noDeck,
  decks: { decks: [noDeck] },
  add: () => {},
  reOrder: () => {},
  scrollTo: () => {},
  setActiveDeck: () => {},
  pushOrUpdateDeck: () => Promise.resolve(),
  removeDeck: () => Promise.resolve(),
  deleteColumn: () => {},
  isDecksLoading: false,
  updateColumnIntervalMs: () => {},
  getNextKey: () => 0,
  updateColumnSpecificSettings: () => {}
});

interface Props {
  children: (context: Context) => JSX.Element;
}

const withDeck = (decks: DeckGrid[], deck: DeckGrid) =>
  decks.some((d) => d.key === deck.key)
    ? decks.map((d) => (d.key === deck.key ? deck : d))
    : [...decks, deck];
const withoutDeck = (decks: DeckGrid[], { key }: DeckGrid) => decks.filter((d) => d.key !== key);

export const DeckManager = ({ children }: Props) => {
  const { username } = useActiveAccount();
  const currentUsername = useLatest(username);

  // The two stores. What is on screen (the list, the open deck) is worked out from them.
  const [accountDecks, setAccountDecks] = useState<DeckGrid[]>([]);
  const [localDecks, setLocalDecks] = useState<DeckGrid[]>(() => get("d")?.decks ?? []);
  useEffect(() => set("d", { decks: localDecks }), [localDecks]);

  const [defaultDeck] = useState(createDefaultDeck);
  const storedDecks = [...accountDecks, ...localDecks];
  const decks = storedDecks.length > 0 ? storedDecks : [defaultDeck];

  const [openedDeck, setOpenedDeck] = useLocalStorage<string>(PREFIX + "_d_ad");
  const layout = decks.find((d) => d.key === openedDeck) ?? decks[0];
  const activeDeck = useLatest(layout.key);

  const [isDecksLoading, setIsDecksLoading] = useState(true);

  useEffect(() => {
    let isCurrent = true;
    setAccountDecks([]);
    setIsDecksLoading(true);
    (username ? getDecks(username) : Promise.resolve<DeckGrid[]>([]))
      .then((items) => isCurrent && setAccountDecks(items))
      .catch(() => isCurrent && error(i18next.t("decks.columns.failed-fetch")))
      .finally(() => isCurrent && setIsDecksLoading(false));
    return () => {
      isCurrent = false;
    };
  }, [username]);

  const saveColumns = (columns: DeckGridItem[]) => {
    const deck = { ...layout, columns };
    if (username && deck.storageType === "account") {
      setAccountDecks((prev) => withDeck(prev, deck));
      updateDeck(username, deck).catch(() => error(i18next.t("decks.columns.failed-update")));
    } else {
      setLocalDecks((prev) => withDeck(prev, deck));
    }
  };

  // Math.max() of an empty list is -Infinity, which used to become the key of the first
  // column added back after deleting every column – breaking the scroll-to-new-column.
  const getNextKey = () =>
    layout.columns.length ? Math.max(...layout.columns.map((c: DeckGridItem) => c.key)) + 1 : 1;

  const add = (column: Omit<DeckGridItem, "id">) => {
    if (layout.columns.some((c) => c.key === column.key)) {
      saveColumns(layout.columns.map((c) => (c.key === column.key ? { id: c.id, ...column } : c)));
    } else {
      saveColumns([...layout.columns, { id: uuid.v4(), ...column, key: getNextKey() }]);
    }
  };

  const reOrder = (originalIndex: number, newIndex: number) => {
    if (newIndex === originalIndex || layout.columns[originalIndex] === undefined) {
      return;
    }

    const columns = [...layout.columns];
    const [column] = columns.splice(originalIndex, 1);
    columns.splice(newIndex, 0, column);
    saveColumns(columns);
  };

  const scrollTo = (key: DeckGridItem["key"]) => {
    const container = document.getElementById("draggable-container");
    const column = container?.children[layout.columns.findIndex((c) => c.key === key)];

    if (container && column) {
      container.scrollTo({
        left:
          container.scrollLeft +
          column.getBoundingClientRect().left -
          container.getBoundingClientRect().left,
        behavior: "smooth"
      });
    }
  };

  // Nothing changes on screen before the server has accepted it.
  const pushOrUpdateDeck = async (deck: DeckGrid) => {
    const isAccountDeck = accountDecks.some((d) => d.key === deck.key);
    let saved = deck;

    try {
      if (username && deck.storageType === "account") {
        if (isAccountDeck) {
          await updateDeck(username, deck);
        } else {
          saved = await createDeck(username, deck);
        }

        setLocalDecks((prev) => withoutDeck(prev, deck));
        // The answer can come after a switch to another account, whose list this is by then.
        if (currentUsername.current === username) {
          setAccountDecks((prev) => withDeck(prev, saved));
        }
      } else {
        if (username && isAccountDeck) {
          await deleteDeck(username, deck);
        }

        setAccountDecks((prev) => withoutDeck(prev, deck));
        setLocalDecks((prev) => withDeck(prev, { ...deck, storageType: "local" }));
      }

      // The deck on screen stays open, wherever it is listed now.
      setOpenedDeck(activeDeck.current === deck.key ? saved.key : activeDeck.current);
    } catch (e) {
      error(i18next.t("decks.deck-save-error"));
    }
  };

  const removeDeck = async (deck: DeckGrid) => {
    try {
      if (username && deck.storageType === "account") {
        await deleteDeck(username, deck);
      }

      const index = decks.findIndex((d) => d.key === deck.key);
      const nextDeck = decks[index + 1] ?? decks[index - 1];
      if (activeDeck.current === deck.key && nextDeck) {
        setOpenedDeck(nextDeck.key);
      }

      setAccountDecks((prev) => withoutDeck(prev, deck));
      setLocalDecks((prev) => withoutDeck(prev, deck));
    } catch (e) {
      error(i18next.t("decks.deck-delete-error"));
    }
  };

  const deleteColumn = (id: string) => saveColumns(layout.columns.filter((c) => c.id !== id));

  const updateColumnSpecificSettings = (
    id: string,
    settings: Partial<DeckGridItem["settings"]>
  ) => {
    if (layout.columns.some((c) => c.id === id)) {
      saveColumns(
        layout.columns.map((c) =>
          c.id === id ? { ...c, settings: { ...c.settings, ...settings } } : c
        )
      );
    }
  };

  const updateColumnIntervalMs = (id: string, value: number) =>
    updateColumnSpecificSettings(id, { updateIntervalMs: value });

  const context: Context = {
    decks: { decks },
    layout,
    add,
    reOrder,
    scrollTo,
    activeDeck: layout.key,
    setActiveDeck: setOpenedDeck,
    pushOrUpdateDeck,
    removeDeck,
    deleteColumn,
    isDecksLoading,
    updateColumnIntervalMs,
    getNextKey,
    updateColumnSpecificSettings
  };

  return <DeckGridContext.Provider value={context}>{children(context)}</DeckGridContext.Provider>;
};
