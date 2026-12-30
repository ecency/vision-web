import {
  type InfiniteData,
  InfiniteQueryObserver,
  type InfiniteQueryObserverOptions,
  QueryClient,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useMutation: (options: unknown) => options,
}));

import { ConfigManager } from "@/modules/core/config";
import type { WrappedResponse } from "@/modules/core/types";
import { getFragmentsInfiniteQueryOptions, getImagesInfiniteQueryOptions } from "../queries";
import { useAddFragment } from "./add-fragment";
import { useRemoveFragment } from "./remove-fragment";
import { useDeleteImage } from "./use-delete-image";

type Row = { id: string; _id: string };
type Mutation = {
  mutationFn: (variables: object) => Promise<unknown>;
  onSuccess: (data: unknown, variables: object) => void;
};

/** The rows as the server has them, the newest first, given out ten at a time. */
let rows: Row[];
let requests: string[];
/** While this is set, a list that is asked for never answers. */
let isHeld = false;

const row = (id: string): Row => ({ id, _id: id });
const names = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `row-${from + i}`);

async function server(input: string, init: { body: string }) {
  const url = new URL(input, "https://ecency.com");
  const { id } = JSON.parse(init.body) as { id?: string };
  if (url.pathname.endsWith("-delete")) {
    rows = rows.filter((r) => r.id !== id);
    return Response.json({});
  }
  if (url.pathname.endsWith("-add")) {
    rows = [row("new"), ...rows];
    return Response.json({ fragments: rows });
  }
  const offset = Number(url.searchParams.get("offset"));
  requests.push(String(offset));
  if (isHeld) {
    await new Promise(() => undefined);
  }
  return Response.json({
    data: rows.slice(offset, offset + 10),
    pagination: { total: rows.length, limit: 10, offset, has_next: offset + 10 < rows.length },
  });
}

async function change(hook: unknown, variables: object) {
  const { mutationFn, onSuccess } = hook as Mutation;
  onSuccess(await mutationFn(variables), variables);
}

/** The list as a screen shows it. */
function show(options: unknown) {
  const list = new InfiniteQueryObserver(
    client,
    options as InfiniteQueryObserverOptions<
      WrappedResponse<Row>,
      Error,
      InfiniteData<WrappedResponse<Row>>
    >
  );
  const stop = list.subscribe(() => undefined);
  return {
    stop,
    ids: () => list.getCurrentResult().data?.pages.flatMap((page) => page.data.map((r) => r.id)),
    settled: () => vi.waitFor(() => expect(list.getCurrentResult().fetchStatus).toBe("idle")),
    loadMore: () => list.fetchNextPage(),
  };
}

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  ConfigManager.setQueryClient(client);
  rows = names(1, 30).map(row);
  requests = [];
  isHeld = false;
  vi.stubGlobal("fetch", vi.fn(server));
});
afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
});

describe.each([
  [
    "pictures",
    () => getImagesInfiniteQueryOptions("alice", "token", 10),
    (id: string) => change(useDeleteImage("alice", "token"), { imageId: id }),
  ],
  [
    "snippets",
    () => getFragmentsInfiniteQueryOptions("alice", "token", 10),
    (id: string) => change(useRemoveFragment("alice", "token"), { fragmentId: id }),
  ],
])("a list of %s after rows were deleted", (_name, options, remove) => {
  it("goes on with the row that follows, also when the list is not read again yet", async () => {
    const list = show(options());
    await list.settled();

    isHeld = true;
    await remove("row-1");
    await remove("row-2");
    await remove("row-3");
    isHeld = false;
    await list.loadMore();
    await list.settled();

    expect(list.ids()).toEqual(names(4, list.ids()!.length + 3));
    expect(list.ids()!.length).toBeGreaterThan(7);
    list.stop();
  });

  it("shows the rows behind the first page when that one was emptied", async () => {
    const list = show(options());
    await list.settled();

    for (const id of names(1, 10)) {
      await remove(id);
    }
    await list.settled();

    expect(list.ids()).toEqual(names(11, 20));
    list.stop();
  });
});

it("a list of snippets shows no row twice after one was added", async () => {
  const list = show(getFragmentsInfiniteQueryOptions("alice", "token", 10));
  await list.settled();

  await change(useAddFragment("alice", "token"), { title: "New", body: "Text" });
  await list.loadMore();

  expect(list.ids()).toEqual(["new", ...names(1, 20)]);
  list.stop();
});
