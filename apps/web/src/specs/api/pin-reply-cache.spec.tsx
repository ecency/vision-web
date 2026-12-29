import React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const broadcast = vi.hoisted(() => vi.fn());
vi.mock("@/api/sdk-mutations", () => ({
  useUpdateReplyMutation: () => ({ mutateAsync: broadcast })
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));
vi.mock("@ecency/sdk", async () => await vi.importActual("@ecency/sdk"));
vi.mock("@/utils", async () => await vi.importActual("@/utils"));
vi.mock("@/features/shared", () => ({ error: vi.fn(), success: vi.fn() }));

import { QueryKeys } from "@ecency/sdk";
import { usePinReply } from "@/api/mutations/pin-reply";
import { getQueryClient } from "@/core/react-query";
import type { Entry } from "@/entities";
import { success } from "@/features/shared";

const post = (json_metadata: object) => ({
  post_id: 1,
  author: "alice",
  permlink: "a-post",
  category: "hive-1",
  title: "T",
  body: "the body",
  json_metadata,
  created: "2026-12-24T10:00:00",
  updated: "2026-12-24T10:00:00",
  active_votes: [],
  stats: {}
});

beforeEach(() => {
  vi.useFakeTimers();
  (globalThis as { clientQueryClient?: unknown }).clientQueryClient = undefined;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("a reply stays pinned on the page while the block with it is still to come", async () => {
  let onNode = post({ tags: ["a"] });
  vi.stubGlobal("fetch", async (_: string, init: { body: string }) => {
    const { id } = JSON.parse(init.body);
    const headers = { "Content-Type": "application/json" };
    return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: onNode }), { headers });
  });
  broadcast.mockImplementation(async () => {
    setTimeout(() => (onNode = post({ tags: ["a"], pinned_reply: "bob/a-reply" })), 2_000);
    return { id: "tx" };
  });
  const client = getQueryClient();
  const key = QueryKeys.posts.entry("/@alice/a-post");
  const shown = post({ tags: ["a"] }) as unknown as Entry;
  client.setQueryData(key, shown);
  const pinned = new Set<unknown>();
  const { result } = renderHook(() => usePinReply({ author: "bob", permlink: "a-reply" } as Entry, shown), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  });
  await result.current.mutateAsync({ pin: true });
  client.getQueryCache().subscribe(() => {
    pinned.add(client.getQueryData<Entry>(key)?.json_metadata?.pinned_reply);
  });
  for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(500);

  expect(success).toHaveBeenCalledWith("g.updated");
  expect(client.getQueryData<Entry>(key)?.json_metadata?.pinned_reply).toBe("bob/a-reply");
  expect([...pinned]).not.toContain(undefined);
});
