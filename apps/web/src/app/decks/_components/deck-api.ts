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

// The dialog waits for the answer.
const REQUEST_TIMEOUT_MS = 30_000;

const post = <T>(
  route: string,
  username: string,
  body: object = {},
  code = getAccessToken(username)
): Promise<T> =>
  axios
    .post<T>(apiBase(`/private-api/${route}`), { code, ...body }, { timeout: REQUEST_TIMEOUT_MS })
    .then((resp) => resp.data);

const deckBody = ({ title, icon, columns }: DeckGrid) => ({
  title: `${title}|${icon ?? ""}`,
  settings: { columns: columns ?? [] }
});

// Each change sends the whole deck. One that arrives late would undo those after it, and the first one after
// a read would undo those that arrive after that read. So all of them wait for the change before, per account.
const lastChanges = new Map<string, Promise<unknown>>();
const afterLastChange = <T>(username: string, send: () => Promise<T>): Promise<T> =>
  (lastChanges.get(username) ?? Promise.resolve()).then(send);

const change = <T>(route: string, username: string, body: object): Promise<T> => {
  // Of now: they may have signed out by the time it is sent.
  const code = getAccessToken(username);
  const answer = afterLastChange(username, () => post<T>(route, username, body, code));
  lastChanges.set(
    username,
    answer.catch(() => {})
  );
  return answer;
};

export const getDecks = (username: string): Promise<DeckGrid[]> =>
  afterLastChange(username, () => post<DeckApiModel[]>("decks", username)).then((decks) =>
    decks.map(convertApiToModel)
  );

/** Answers with the deck under the id the server gave it: later changes must name that id. */
export const createDeck = (username: string, deck: DeckGrid): Promise<DeckGrid> =>
  // The answer lists every deck of the account, the new one last.
  change<{ decks: DeckApiModel[] }>("decks-add", username, deckBody(deck)).then(({ decks }) => ({
    ...deck,
    key: decks[decks.length - 1]._id
  }));

export const updateDeck = (username: string, deck: DeckGrid): Promise<any[]> =>
  change("decks-update", username, { id: deck.key, ...deckBody(deck) });

export const deleteDeck = (username: string, deck: DeckGrid): Promise<any[]> =>
  change("decks-delete", username, { id: deck.key });
