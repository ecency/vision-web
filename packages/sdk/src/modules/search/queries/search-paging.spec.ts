import {
  type InfiniteData,
  InfiniteQueryObserver,
  type InfiniteQueryObserverOptions,
  QueryClient,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchResponse } from "../types/search-response";
import { getSearchApiInfiniteQueryOptions } from "./get-search-api-infinite-query-options";
import { getControversialRisingInfiniteQueryOptions } from "./get-search-query-options";

// A browser: on a server nothing is tried again.
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isServer: false,
}));

const SIZE = 2;
const row = (id: number) => ({ id, author: "bob", permlink: `post-${id}` });
const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** The search service: it keeps the place of a reader for a while, then says that nothing matches. */
let matches: number[];
let places: Map<string, number>;
let answers: (() => Response) | undefined;
let requests: (string | undefined)[];
/** The number of the request whose place is forgotten at once. */
let forgets: number | undefined;
/** The number of the request that is one too many for the service. */
let refuses: number | undefined;

function server(_url: string, init: { body: string }) {
  const { scroll_id } = JSON.parse(init.body) as { scroll_id?: string };
  requests.push(scroll_id);
  if (answers) {
    return answers();
  }
  if (requests.length === refuses) {
    return new Response("slow down", { status: 429 });
  }
  const from = scroll_id ? places.get(scroll_id) : 0;
  if (from === undefined) {
    return Response.json({ took: 1, hits: 0, results: [] });
  }
  const results = matches.slice(from, from + SIZE).map(row);
  const page: Record<string, unknown> = { took: 1, hits: matches.length, results };
  if (results.length === SIZE) {
    const next = `place-${requests.length}`;
    if (requests.length !== forgets) {
      places.set(next, from + SIZE);
    }
    page.scroll_id = next;
  }
  return Response.json(page);
}

let client: QueryClient;

/** The results as a screen shows them. */
async function open(options: unknown, more: object = { retry: false }) {
  const list = new InfiniteQueryObserver(client, {
    ...(options as InfiniteQueryObserverOptions<
      SearchResponse,
      Error,
      InfiniteData<SearchResponse>
    >),
    ...more,
  });
  list.subscribe(() => undefined);
  await vi.waitFor(() => expect(list.getCurrentResult().isFetching).toBe(false));
  return {
    ids: () => list.getCurrentResult().data?.pages.flatMap((page) => page.results.map((r) => r.id)),
    now: () => list.getCurrentResult(),
    more: () => list.fetchNextPage(),
    readAgain: () => list.refetch(),
  };
}

beforeEach(() => {
  client = new QueryClient();
  matches = ids(1, 5);
  places = new Map();
  answers = undefined;
  requests = [];
  forgets = undefined;
  refuses = undefined;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => server(url, init)));
});
afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
});

describe.each([
  ["a search", () => getSearchApiInfiniteQueryOptions("coffee", "relevance", true)],
  ["the rising posts", () => getControversialRisingInfiniteQueryOptions("rising", "week")],
])("the pages of %s", (_name, options) => {
  it("go on where the reader is when the service has forgotten the place", async () => {
    const list = await open(options());
    await list.more();
    places.clear();
    await list.more();

    expect(list.ids()).toEqual(ids(1, 5));
    expect(list.now().hasNextPage).toBe(false);
    expect(list.now().data?.pages.map((page) => page.hits)).toEqual([5, 5, 5]);
  });

  it("show no row twice when a newer one came on top meanwhile", async () => {
    const list = await open(options());
    places.clear();
    matches = [9, ...matches];
    await list.more();
    await list.more();

    expect(list.ids()).toEqual([1, 2, 3, 4, 5]);
  });

  it("leave out nothing when posts further up were deleted before a lost place is found again", async () => {
    matches = ids(1, 9);
    const list = await open(options());
    await list.more();
    places.clear();
    // One and three are gone: five and six are on the second page now.
    matches = [2, 4, 5, 6, 7, 8, 9];
    await list.more();
    await list.more();

    expect(list.ids()).toEqual(ids(1, 9));
  });

  it("are not at their end when the search can not be started again", async () => {
    const list = await open(options());
    answers = () => Response.json({ took: 1, hits: 0, results: [] });
    await list.more();

    expect(list.now().isFetchNextPageError).toBe(true);
    expect(list.now().hasNextPage).toBe(true);
    expect(list.ids()).toEqual([1, 2]);
    // The place, and one new search.
    expect(requests).toHaveLength(3);
  });

  it("ask for a lost place once, whatever the service answers to the new search", async () => {
    const list = await open(options(), { retryDelay: 0 });
    answers = () => Response.json({ took: 1, hits: 0, results: [] });
    await list.more();

    expect(list.now().isFetchNextPageError).toBe(true);
    expect(requests).toHaveLength(3);
  });

  it("are not read from the first one again when the service refuses on the way", async () => {
    const list = await open(options(), { retryDelay: 0 });
    await list.more();
    places.clear();
    refuses = requests.length + 3;
    await list.more();

    expect(list.now().isFetchNextPageError).toBe(true);
    expect(requests).toHaveLength(refuses);
  });

  it("are tried again when the service refuses the next one for a moment", async () => {
    const list = await open(options(), { retryDelay: 0 });
    refuses = requests.length + 1;
    await list.more();

    expect(list.ids()).toEqual(ids(1, 4));
  });

  it("are not all read again to find a place that is very far down", async () => {
    matches = ids(1, 60);
    const list = await open(options());
    for (let i = 0; i < 10; i++) {
      await list.more();
    }
    expect(list.ids()).toEqual(ids(1, 22));
    places.clear();
    const before = requests.length;
    await list.more();

    expect(list.now().isFetchNextPageError).toBe(true);
    expect(requests).toHaveLength(before + 1);

    // The reader asks for it: "Try again".
    await list.more();
    expect(list.now().isFetchNextPageError).toBe(false);
    expect(list.ids()).toEqual(ids(1, 24));
  });

  it("stay as they are when a place is lost while the whole list is read again", async () => {
    const list = await open(options());
    await list.more();
    forgets = 3;
    await list.readAgain();

    expect(list.ids()).toEqual(ids(1, 4));
    expect(list.now().isRefetchError).toBe(true);
    expect(list.now().hasNextPage).toBe(true);
  });

  it("are not at their end when the next one can not be read", async () => {
    const list = await open(options());
    answers = () => new Response("bad gateway", { status: 502 });
    await list.more();

    expect(list.now().isFetchNextPageError).toBe(true);
    expect(list.now().hasNextPage).toBe(true);
    expect(requests).toHaveLength(2);
  });

  it.each([
    ["the last page is full, so an empty one follows", 4, 3],
    ["the last page is short", 3, 2],
    ["nothing matches", 0, 1],
  ])("end when %s", async (_case, total, reads) => {
    matches = ids(1, total);
    const list = await open(options());
    for (let i = 0; i < 5 && list.now().hasNextPage; i++) {
      await list.more();
    }

    expect(list.now().hasNextPage).toBe(false);
    expect(list.now().isError).toBe(false);
    expect(list.ids()).toEqual(matches);
    expect(requests).toHaveLength(reads);
  });
});
