import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
const broadcast = vi.hoisted(() => vi.fn((..._args: unknown[]) => ({})));
vi.mock("@/modules/core/hive-tx", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/core/hive-tx")>()),
  callRPCWithFallback: vi.fn(async (primary: { method: string; params: unknown }) => ({
    result: await rpc(primary.method, primary.params),
    method: primary.method
  }))
}));
vi.mock("@/modules/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/core")>()),
  useBroadcastMutation: broadcast
}));

import { ConfigManager } from "@/modules/core";
import {
  addOptimisticDiscussionEntry,
  removeOptimisticDiscussionEntry
} from "../cache/discussions-cache-utils";
import { useDeleteComment } from "../mutations/use-delete-comment";
import { useUpdateReply } from "../mutations/use-update-reply";
import type { Entry } from "../types";
import { getDiscussionsQueryOptions } from "./get-discussions-query-options";

const root = { author: "bob", permlink: "a-post" } as Entry;
const comment = (permlink: string, more: Partial<Entry> = {}) =>
  ({
    author: "alice",
    permlink,
    parent_author: "bob",
    parent_permlink: "a-post",
    created: new Date().toISOString().split(".")[0],
    pending_payout_value: "0.000 HBD",
    author_payout_value: "0.000 HBD",
    curator_payout_value: "0.000 HBD",
    body: "old text",
    json_metadata: {},
    ...more
  }) as unknown as Entry;

let nr = 0;
describe("a thread and what was just done in it", () => {
  let client: QueryClient;
  let onNode: Entry[];
  let thread: QueryObserver<Entry[], Error>;
  let reply: string;
  const shown = () => thread.getCurrentResult().data?.map((e) => [e.permlink, e.body]);
  const mutation = (use: () => unknown) => {
    use();
    const onSent = broadcast.mock.calls.at(-1)![3] as (
      result: unknown,
      v: unknown,
      context: unknown
    ) => Promise<void>;
    const options = broadcast.mock.calls.at(-1)![6] as {
      onMutate: (v: unknown) => Promise<unknown>;
      onError: (e: Error, v: unknown, context: unknown) => void;
    };
    return { ...options, onSent };
  };

  beforeEach(async () => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    ConfigManager.setQueryClient(client);
    reply = `reply-${++nr}`;
    onNode = [comment(reply)];
    rpc.mockImplementation(async () =>
      Object.fromEntries(onNode.map((e) => [`${e.author}/${e.permlink}`, structuredClone(e)]))
    );
    thread = new QueryObserver(client, getDiscussionsQueryOptions(root) as never);
    thread.subscribe(() => {});
    await vi.waitFor(() => expect(shown()).toEqual([[reply, "old text"]]));
  });

  const target = () => ({
    author: "alice",
    permlink: reply,
    parentAuthor: "bob",
    parentPermlink: "a-post",
    title: "",
    body: "new text",
    jsonMetadata: { app: "ecency" }
  });

  it("keeps a reply that the node does not have yet", async () => {
    addOptimisticDiscussionEntry(comment("new", { is_optimistic: true }), "bob", "a-post", client);
    await thread.refetch();
    expect(shown()).toHaveLength(2);

    onNode.push(comment("new", { body: "as the node has it" }));
    await thread.refetch();
    expect(shown()).toContainEqual(["new", "as the node has it"]);
    expect(shown()).toHaveLength(2);
  });

  it("gives up on a reply that no node has after ten minutes", async () => {
    addOptimisticDiscussionEntry(comment("new", { is_optimistic: true }), "bob", "a-post", client);
    const later = (minutes: number) => vi.spyOn(Date, "now").mockReturnValue(started + minutes * 60_000);
    const started = Date.now();
    let now = later(9);
    await thread.refetch();
    expect(shown()).toHaveLength(2);
    now.mockRestore();
    now = later(11);
    await thread.refetch();
    now.mockRestore();
    expect(shown()).toEqual([[reply, "old text"]]);
  });

  it("keeps the notice in place of a comment that was taken down", async () => {
    ConfigManager.setDmcaLists({ posts: [`@alice/${reply}`] });
    const { onMutate } = mutation(() => useUpdateReply("alice"));
    await onMutate(target());
    await thread.refetch();
    ConfigManager.setDmcaLists({});
    expect(shown()).toEqual([[reply, "This post is not available."]]);
  });

  it("drops a reply that could not be sent, also when it is loaded again", async () => {
    addOptimisticDiscussionEntry(comment("new", { is_optimistic: true }), "bob", "a-post", client);
    expect(shown()).toHaveLength(2);

    removeOptimisticDiscussionEntry("alice", "new", "bob", "a-post", client);
    expect(shown()).toEqual([[reply, "old text"]]);
    await thread.refetch();
    expect(shown()).toEqual([[reply, "old text"]]);
  });

  it("does not bring a deleted comment back while a node still has it", async () => {
    const { onMutate } = mutation(() => useDeleteComment("alice"));
    await onMutate(target());
    expect(shown()).toEqual([]);

    await thread.refetch();
    expect(shown()).toEqual([]);
  });

  it("shows it again when it could not be deleted", async () => {
    const { onMutate, onError } = mutation(() => useDeleteComment("alice"));
    const context = await onMutate(target());
    onError(new Error("refused"), target(), context);
    expect(shown()).toEqual([[reply, "old text"]]);

    await thread.refetch();
    expect(shown()).toEqual([[reply, "old text"]]);
  });

  it("believes the node again about a deleted comment after a minute", async () => {
    const { onMutate, onSent } = mutation(() => useDeleteComment("alice"));
    const context = await onMutate(target());
    await onSent({}, target(), context);
    const later = Date.now() + 61_000;
    const now = vi.spyOn(Date, "now").mockReturnValue(later);
    await thread.refetch();
    now.mockRestore();
    expect(shown()).toEqual([[reply, "old text"]]);
  });

  it("shows the new text of an edited comment at once, and while a node has the old one", async () => {
    const { onMutate } = mutation(() => useUpdateReply("alice"));
    await onMutate(target());
    expect(shown()).toEqual([[reply, "new text"]]);

    await thread.refetch();
    expect(shown()).toEqual([[reply, "new text"]]);
  });

  it.each([
    ["an edit", useUpdateReply, (id: string) => [[id, "new text"]]],
    ["a deletion", useDeleteComment, () => []]
  ])("counts the minute of %s from when it was sent, not from when signing began", async (_, use, after) => {
    const { onMutate, onSent } = mutation(() => use("alice"));
    const context = await onMutate(target());
    const started = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(started + 65_000);
    try {
      await thread.refetch();
      expect(shown()).toEqual(after(reply));
      await onSent({}, target(), context);
      now.mockReturnValue(started + 120_000);
      await thread.refetch();
      expect(shown()).toEqual(after(reply));
      now.mockReturnValue(started + 126_000);
      await thread.refetch();
      expect(shown()).toEqual([[reply, "old text"]]);
    } finally {
      now.mockRestore();
    }
  });

  it("lets a deleted comment go after its minute, also when no answer has it any more", async () => {
    const { onMutate, onSent } = mutation(() => useDeleteComment("alice"));
    const context = await onMutate(target());
    await onSent({}, target(), context);
    const later = Date.now() + 61_000;
    const now = vi.spyOn(Date, "now").mockReturnValue(later);
    const gone = vi.spyOn(Map.prototype, "delete");
    try {
      rpc.mockResolvedValue({});
      await thread.refetch();
      expect(gone).toHaveBeenCalledWith(`alice/${reply}`);
    } finally {
      gone.mockRestore();
      now.mockRestore();
    }
  });

  it("shows the text from before an edit and a deletion that are both refused, without a node", async () => {
    const edit = mutation(() => useUpdateReply("alice"));
    const first = await edit.onMutate(target());
    const { onMutate, onError } = mutation(() => useDeleteComment("alice"));
    const second = await onMutate(target());
    rpc.mockRejectedValue(new Error("no node"));
    edit.onError(new Error("refused"), target(), first);
    onError(new Error("refused"), target(), second);
    expect(shown()).toEqual([[reply, "old text"]]);
  });

  it("keeps an edit that was sent when the next change is refused", async () => {
    for (const use of [useUpdateReply, useDeleteComment]) {
      const { onMutate, onError } = mutation(() => use("alice"));
      await mutation(() => useUpdateReply("alice")).onMutate(target());
      const again = { ...target(), body: "newer text" };
      const context = await onMutate(again);
      onError(new Error("refused"), again, context);
      expect(shown()).toEqual([[reply, "new text"]]);

      // The node has neither.
      await thread.refetch();
      expect(shown()).toEqual([[reply, "new text"]]);
    }
  });

  it("keeps an edit that is on its way when the one before it fails", async () => {
    const { onMutate, onError } = mutation(() => useUpdateReply("alice"));
    const first = await onMutate(target());
    const newer = { ...target(), body: "newer text" };
    const second = await onMutate(newer);
    onError(new Error("refused"), target(), first);
    expect(shown()).toEqual([[reply, "newer text"]]);
    await thread.refetch();
    expect(shown()).toEqual([[reply, "newer text"]]);

    // At once, and not only when a node answers: the text before it failed as well.
    rpc.mockRejectedValue(new Error("no node"));
    onError(new Error("refused"), newer, second);
    expect(shown()).toEqual([[reply, "old text"]]);
  });

  it("keeps an edit that is still being signed a minute after the one before it was sent", async () => {
    const { onMutate, onSent } = mutation(() => useUpdateReply("alice"));
    const first = await onMutate(target());
    const newer = { ...target(), body: "newer text" };
    const second = await onMutate(newer);
    await onSent({}, target(), first);

    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61_000);
    await thread.refetch();
    expect(shown()).toEqual([[reply, "newer text"]]);

    await onSent({}, newer, second);
    now.mockReturnValue(Date.now() + 61_000);
    await thread.refetch();
    now.mockRestore();
    expect(shown()).toEqual([[reply, "old text"]]);
  });

  it("looks for waiting replies in the cache that the thread is read for", async () => {
    addOptimisticDiscussionEntry(comment("here", { is_optimistic: true }), "bob", "a-post", client);
    const options = getDiscussionsQueryOptions(root);
    const other = new QueryClient();
    other.setQueryData(options.queryKey, [comment("there", { is_optimistic: true })]);
    const list = await other.fetchQuery({ ...options, staleTime: 0 });
    expect(list.map((e) => e.permlink)).toEqual([reply, "there"]);
  });

  it("shows the old text again when an edit and the deletion after it are refused", async () => {
    const edit = mutation(() => useUpdateReply("alice"));
    const deletion = mutation(() => useDeleteComment("alice"));
    const first = await edit.onMutate(target());
    const second = await deletion.onMutate(target());
    edit.onError(new Error("refused"), target(), first);
    deletion.onError(new Error("refused"), target(), second);
    await vi.waitFor(() => expect(shown()).toEqual([[reply, "old text"]]));
  });

  it("shows the old text again when it was refused after a long time", async () => {
    const { onMutate, onError } = mutation(() => useUpdateReply("alice"));
    // The same thread in another order, which nobody looks at now.
    const other = ["posts", "discussions", "bob", "a-post", "other order"];
    client.setQueryData(other, [comment(reply)]);
    const context = await onMutate(target());
    const later = Date.now() + 61_000;
    const now = vi.spyOn(Date, "now").mockReturnValue(later);
    await thread.refetch();
    now.mockRestore();
    onError(new Error("refused"), target(), context);
    expect(client.getQueryData<Entry[]>(other)?.map((e) => e.body)).toEqual(["old text"]);
  });

  it("shows the old text again when the edit could not be sent", async () => {
    const { onMutate, onError } = mutation(() => useUpdateReply("alice"));
    const context = await onMutate(target());
    onError(new Error("refused"), target(), context);
    expect(shown()).toEqual([[reply, "old text"]]);

    await thread.refetch();
    expect(shown()).toEqual([[reply, "old text"]]);
  });
});
