import React, { JSX, useEffect, useRef, useState } from "react";
import { createDefaultDeck } from "./consts";
import { DeckGrid, DeckGridItem, DeckGrids } from "./types";
import * as uuid from "uuid";
import useLatest from "react-use/lib/useLatest";
import useLocalStorage from "react-use/lib/useLocalStorage";
import { createDeck, deleteDeck, getDecks, updateDeck } from "./deck-api";
import { get, PREFIX, set } from "@/utils/local-storage";
import { error } from "@/features/shared";
import i18next from "i18next";
import { uniqueBy } from "remeda";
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
  /** False when the deck could not be saved. */
  pushOrUpdateDeck: (deck: DeckGrid) => Promise<boolean>;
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
  pushOrUpdateDeck: () => Promise.resolve(false),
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
/** The copy stays when it is not the same any more, such as with a column added in another tab. */
const withoutCopy = (decks: DeckGrid[], copy?: DeckGrid) =>
  decks.filter((d) => JSON.stringify(d) !== JSON.stringify(copy));
const storedLocalDecks = (): DeckGrid[] => get("d")?.decks ?? [];
// Math.max() of an empty list is -Infinity, which used to become the key of the first
// column added back after deleting every column – breaking the scroll-to-new-column.
const nextKey = (columns: DeckGridItem[]) =>
  columns.length ? Math.max(...columns.map(({ key }) => key)) + 1 : 1;

/** The columns with what has changed in a copy of them since both were as in `base`. */
const withChangesOf = (columns: DeckGridItem[], copy: DeckGridItem[], base: DeckGridItem[]) => {
  const inCopy = new Map(copy.map((c) => [c.id, c]));
  const inBase = new Map(base.map((c) => [c.id, c]));
  const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const kept = columns
    .filter(({ id }) => inCopy.has(id) || !inBase.has(id))
    .map((c) => {
      const other = inCopy.get(c.id);
      const was = inBase.get(c.id);
      if (!other || isSame(other, was)) return c;
      if (other.type !== c.type) return other;
      const old: Record<string, unknown> = { ...was?.settings };
      const changed = Object.entries(other.settings).filter(([k, v]) => !isSame(v, old[k]));
      return { ...c, settings: { ...c.settings, ...Object.fromEntries(changed) } };
    });
  return copy
    .filter((c) => !isSame(c, inBase.get(c.id)) && !columns.some(({ id }) => id === c.id))
    .reduce((all, c) => [...all, { ...c, key: nextKey(all) }], kept);
};

export const DeckManager = ({ children }: Props) => {
  const { username } = useActiveAccount();
  const currentUsername = useLatest(username);

  // The two stores. What is on screen (the list, the open deck) is worked out from them.
  const [accountDecks, setAccountDecks] = useState<DeckGrid[]>([]);
  const [localDecks, setLocalDecks] = useState(storedLocalDecks);
  // Changes the browser did not store, such as when it has no room. The next one takes them along.
  const unstoredChanges = useRef<((decks: DeckGrid[]) => DeckGrid[])[]>([]);
  // Made to what is stored, not to what is on screen: another tab may have changed it.
  const currentLocalDecks = () =>
    unstoredChanges.current.reduce((decks, change) => change(decks), storedLocalDecks());
  // Written at once, so leaving the page loses nothing.
  const changeLocalDecks = (change: (decks: DeckGrid[]) => DeckGrid[]) => {
    unstoredChanges.current.push(change);
    const next = currentLocalDecks();
    set("d", { decks: next });
    const isStored = JSON.stringify(storedLocalDecks()) === JSON.stringify(next);
    if (isStored) {
      unstoredChanges.current = [];
    }
    setLocalDecks(next);
    return isStored;
  };

  const [defaultDeck] = useState(createDefaultDeck);
  // A deck on its way to this browser is in both for a moment.
  const storedDecks = uniqueBy([...accountDecks, ...localDecks], (d) => d.key);
  const decks = storedDecks.length > 0 ? storedDecks : [defaultDeck];

  const [openedDeck, setOpenedDeck] = useLocalStorage<string>(PREFIX + "_d_ad");
  const layout = decks.find((d) => d.key === openedDeck) ?? decks[0];
  const activeDeck = useLatest(layout.key);

  const [isDecksLoading, setIsDecksLoading] = useState(true);

  useEffect(() => {
    // A read that is given up holds up nothing that comes after it.
    const controller = new AbortController();
    const { signal } = controller;
    setAccountDecks([]);
    setIsDecksLoading(true);
    (username ? getDecks(username, signal) : Promise.resolve<DeckGrid[]>([]))
      .then((items) => {
        if (signal.aborted) return;
        setAccountDecks(items);
        // One that was on its way to the account when the page was left is there now, not here.
        setLocalDecks(currentLocalDecks());
      })
      .catch(() => !signal.aborted && error(i18next.t("decks.columns.failed-fetch")))
      .finally(() => !signal.aborted && setIsDecksLoading(false));
    return () => controller.abort();
  }, [username]);

  // A local deck is changed as it is stored: it can be open in another tab too.
  const changeColumns = (change: (columns: DeckGridItem[]) => DeckGridItem[]) => {
    if (username && layout.storageType === "account") {
      const deck = { ...layout, columns: change(layout.columns) };
      setAccountDecks((prev) => withDeck(prev, deck));
      updateDeck(username, deck).catch(() => error(i18next.t("decks.columns.failed-update")));
    } else {
      changeLocalDecks((prev) => {
        const deck = prev.find((d) => d.key === layout.key) ?? layout;
        return withDeck(prev, { ...deck, columns: change(deck.columns) });
      });
    }
  };

  const add = (column: Omit<DeckGridItem, "id">) => {
    const replaced = layout.columns.find((c) => c.key === column.key);
    const added = { id: uuid.v4(), ...column };
    changeColumns((columns) =>
      replaced
        ? columns.map((c) => (c.id === replaced.id ? { id: c.id, ...column } : c))
        : [...columns, { ...added, key: nextKey(columns) }]
    );
  };

  const reOrder = (originalIndex: number, newIndex: number) => {
    const moved = layout.columns[originalIndex];
    if (newIndex === originalIndex || !moved) {
      return;
    }

    changeColumns((columns) => {
      const others = columns.filter((c) => c.id !== moved.id);
      others.splice(newIndex, 0, ...columns.filter((c) => c.id === moved.id));
      return others;
    });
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

  // The columns that a move here without an answer has left in this browser, by deck.
  const leftColumns = useRef<Record<string, DeckGridItem[]>>({});

  // Nothing changes on screen before the server has accepted it.
  const pushOrUpdateDeck = async (edited: DeckGrid) => {
    const isAccountDeck = accountDecks.some((d) => d.key === edited.key);
    const localCopyIn = (localDecks: DeckGrid[]) => localDecks.find((d) => d.key === edited.key);
    const withColumnsOf = (copy?: DeckGrid) => {
      if (copy && !isAccountDeck) return { ...edited, columns: copy.columns };
      // Another tab may have changed the copy that such a move has left.
      const left = edited.storageType === "local" && leftColumns.current[edited.key];
      return copy && left
        ? { ...edited, columns: withChangesOf(edited.columns, copy.columns, left) }
        : edited;
    };
    const localCopy = localCopyIn(currentLocalDecks());
    const deck = withColumnsOf(localCopy);
    let saved = deck;

    try {
      if (username && deck.storageType === "account") {
        if (isAccountDeck) {
          await updateDeck(username, deck);
        } else {
          saved = await createDeck(username, deck);
          changeLocalDecks((prev) => withoutCopy(prev, localCopy));
        }

        // The answer can come after a switch to another account, whose list this is by then.
        if (currentUsername.current === username) {
          setAccountDecks((prev) => withDeck(prev, saved));
        }
      } else {
        // Stored here before it is deleted there, so there is a copy at any time.
        const isStored = changeLocalDecks((prev) =>
          withDeck(prev, { ...withColumnsOf(localCopyIn(prev)), storageType: "local" })
        );
        if (username && isAccountDeck) {
          if (!isStored) {
            unstoredChanges.current.pop();
            setLocalDecks(currentLocalDecks());
            throw new Error("The browser has no room for the deck");
          }
          if (!localCopy || !leftColumns.current[deck.key]) {
            leftColumns.current[deck.key] = deck.columns;
          }
          await deleteDeck(username, deck).catch((e) => {
            // Only a clear no means that it is still there. Otherwise this copy may be the only
            // one, and so may one that was here before: it is from such a try.
            if (e.response?.status < 500 && !localCopy) {
              changeLocalDecks((prev) => withoutCopy(prev, { ...deck, storageType: "local" }));
            }
            throw e;
          });
          // Another tab may have changed it meanwhile.
          setLocalDecks(currentLocalDecks());
        }

        setAccountDecks((prev) => withoutDeck(prev, deck));
      }

      // The deck on screen stays open, wherever it is listed now.
      setOpenedDeck(activeDeck.current === deck.key ? saved.key : activeDeck.current);
      return true;
    } catch (e) {
      error(i18next.t("decks.deck-save-error"));
      return false;
    }
  };

  const removeDeck = async (deck: DeckGrid) => {
    let localCopy = currentLocalDecks().find((d) => d.key === deck.key);
    try {
      if (username && deck.storageType === "account" && !(await deleteDeck(username, deck))) {
        // The account has it no more: it may have been moved here, such as in another tab.
        localCopy = undefined;
      }

      const index = decks.findIndex((d) => d.key === deck.key);
      const nextDeck = decks[index + 1] ?? decks[index - 1];
      if (activeDeck.current === deck.key && nextDeck) {
        setOpenedDeck(nextDeck.key);
      }

      setAccountDecks((prev) => withoutDeck(prev, deck));
      changeLocalDecks((prev) => withoutCopy(prev, localCopy));
    } catch (e) {
      error(i18next.t("decks.deck-delete-error"));
    }
  };

  const deleteColumn = (id: string) =>
    changeColumns((columns) => columns.filter((c) => c.id !== id));

  const updateColumnSpecificSettings = (
    id: string,
    settings: Partial<DeckGridItem["settings"]>
  ) => {
    if (layout.columns.some((c) => c.id === id)) {
      changeColumns((columns) =>
        columns.map((c) => (c.id === id ? { ...c, settings: { ...c.settings, ...settings } } : c))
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
    getNextKey: () => nextKey(layout.columns),
    updateColumnSpecificSettings
  };

  return <DeckGridContext.Provider value={context}>{children(context)}</DeckGridContext.Provider>;
};
