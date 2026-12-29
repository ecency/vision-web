import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockEntry } from "@/specs/test-utils";
import type { Entry } from "@/entities";

vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return { QueryKeys: actual.QueryKeys };
});
vi.mock("@/features/shared", () => ({ error: vi.fn(), info: vi.fn(), success: vi.fn() }));
vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: { useUpdateReblogsCount: () => ({ update: vi.fn() }) }
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));
vi.mock("@/api/sdk-mutations", () => ({
  useReblogMutation: () => ({ mutateAsync: vi.fn(async () => undefined) })
}));
vi.mock("@/api/rc-shortfall-report", () => ({ reportRcRejection: vi.fn() }));
vi.mock("@/utils/refresh-quests", () => ({ scheduleQuestsRefresh: vi.fn() }));

import { QueryKeys } from "@ecency/sdk";
import { useEntryReblog } from "@/api/mutations/entry-reblog-sdk";

const entry = mockEntry({ author: "bob", permlink: "old-post", reblogs: 2 } as Partial<Entry>);
const names = QueryKeys.posts.rebloggedBy("bob", "old-post");

function setup() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(() => useEntryReblog(entry), { wrapper }) };
}

describe("useEntryReblog and the accounts that reblogged the post", () => {
  let hook: ReturnType<typeof setup>;
  beforeEach(() => {
    hook = setup();
  });

  it("takes the account off the list when its reblog is removed", async () => {
    hook.client.setQueryData(names, ["zed", "alice"]);
    await act(() => hook.result.current.mutateAsync({ isDelete: true }));
    expect(hook.client.getQueryData(names)).toEqual(["zed"]);
  });

  it("puts the account on the list once when it reblogs", async () => {
    hook.client.setQueryData(names, ["zed"]);
    await act(() => hook.result.current.mutateAsync({ isDelete: false }));
    await act(() => hook.result.current.mutateAsync({ isDelete: false }));
    expect(hook.client.getQueryData(names)).toEqual(["zed", "alice"]);
  });

  it("makes no list out of nothing when it was never read", async () => {
    await act(() => hook.result.current.mutateAsync({ isDelete: true }));
    expect(hook.client.getQueryData(names)).toBeUndefined();
  });
});
