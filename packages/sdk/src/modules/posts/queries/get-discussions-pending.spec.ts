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
    created: "2026-01-01T00:00:00",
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
    const options = broadcast.mock.calls.at(-1)![6] as {
      onMutate: (v: unknown) => Promise<unknown>;
      onError: (e: Error, v: unknown, context: unknown) => void;
    };
    return options;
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
    const { onMutate } = mutation(() => useDeleteComment("alice"));
    await onMutate(target());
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

    onError(new Error("refused"), newer, second);
    await vi.waitFor(() => expect(shown()).toEqual([[reply, "old text"]]));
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
