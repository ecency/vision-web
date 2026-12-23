import axios from "axios";
import { DeckGrid, DeckGridItem } from "./types";
import { getAccessToken } from "@/utils";
import { apiBase } from "@/api/helper";

interface DeckApiModel {
  _id: string;
  title: string;
  settings: {
    columns: DeckGridItem[];
  };
}

function convertApiToModel(data: DeckApiModel): DeckGrid {
  const [title, icon] = data.title.split("|");
  return {
    key: data._id,
    title,
    icon,
    columns: data.settings.columns ?? [],
    storageType: "account"
  };
}

// The page and the dialog wait for the answer.
const REQUEST_TIMEOUT_MS = 30_000;

// One after the other, per account. Each change sends the whole deck: one that arrives late would undo those
// after it, and the first one after a read those that the read did not have yet.
const lastAnswers = new Map<string, Promise<unknown>>();
const post = <T>(
  route: string,
  username: string,
  body: () => object,
  signal?: AbortSignal
): Promise<T> => {
  const code = getAccessToken(username);
  const answer = (lastAnswers.get(username) ?? Promise.resolve())
    .then(() =>
      axios.post<T>(
        apiBase(`/private-api/${route}`),
        // They may have signed out by the time it is sent.
        { code: getAccessToken(username) ?? code, ...body() },
        { timeout: REQUEST_TIMEOUT_MS, signal }
      )
    )
    .then((resp) => resp.data);
  lastAnswers.set(
    username,
    answer.catch(() => {})
  );
  return answer;
};

const deckBody = ({ title, icon, columns }: DeckGrid) => ({
  title: `${title}|${icon ?? ""}`,
  settings: { columns: columns ?? [] }
});

export const getDecks = (username: string, signal: AbortSignal): Promise<DeckGrid[]> =>
  post<DeckApiModel[]>("decks", username, () => ({}), signal).then((decks) =>
    decks.map(convertApiToModel)
  );

/** Answers with the deck under the id the server gave it: later changes must name that id. */
export const createDeck = (username: string, deck: DeckGrid): Promise<DeckGrid> =>
  // The answer lists every deck of the account, the new one last.
  post<{ decks: DeckApiModel[] }>("decks-add", username, () => deckBody(deck)).then(
    ({ decks }) => ({
      ...deck,
      key: decks[decks.length - 1]._id
    })
  );

type DeckChange = { deck: DeckGrid; answer: Promise<unknown> };
const waitingChanges = new Map<string, DeckChange>();

/** A change that waits for its turn takes the newer ones of its deck along: the last one holds them all. */
export const updateDeck = (username: string, deck: DeckGrid): Promise<unknown> => {
  const waiting = waitingChanges.get(deck.key);
  if (waiting) {
    waiting.deck = deck;
    return waiting.answer;
  }

  const change: DeckChange = {
    deck,
    answer: post("decks-update", username, () => {
      waitingChanges.delete(deck.key);
      return { id: deck.key, ...deckBody(change.deck) };
    })
  };
  waitingChanges.set(deck.key, change);
  return change.answer;
};

/** Answers whether it was still there. It may be gone by a try whose answer was lost, or by another tab. */
export const deleteDeck = (username: string, deck: DeckGrid): Promise<boolean> => {
  // A change that comes after this one is sent after it, not along with one before it.
  waitingChanges.delete(deck.key);
  return post("decks-delete", username, () => ({ id: deck.key })).then(
    () => true,
    (e) => {
      if (e.response?.status !== 404) throw e;
      return false;
    }
  );
};
