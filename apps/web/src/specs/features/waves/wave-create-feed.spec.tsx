import { act, renderHook } from "@testing-library/react";
import { InfiniteData, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getWavesFeedQueryOptions, getWavesLatestFeedQueryOptions } from "@ecency/sdk";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockEntry } from "@/specs/test-utils";
import type { WaveEntry } from "@/entities";

const posted = mockEntry({ author: "alice", permlink: "wave-new", post_id: "uuid" as any });

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountPostsQueryOptions: (host: string) => ({
    queryKey: ["containers", host],
    // hive.flow has no container yet, so the wave goes to ecency.waves.
    queryFn: async () => (host === "ecency.waves" ? [{ author: host, permlink: "today" }] : [])
  })
}));
vi.mock("@/features/shared", () => ({ error: vi.fn() }));
vi.mock("@/core/hooks/use-active-username", () => ({ useActiveUsername: () => "alice" }));
vi.mock("@/features/waves/components/wave-form/api/use-waves-api", () => ({
  useWavesApi: () => ({ mutateAsync: async () => posted })
}));
vi.mock("@/features/waves/components/wave-form/api/use-community-api", () => ({
  useCommunityApi: () => ({ mutateAsync: vi.fn() })
}));

import { useWaveCreate } from "@/features/waves/components/wave-form/api/use-wave-create";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const list = (params: Parameters<typeof getWavesFeedQueryOptions>[0]) =>
  getWavesFeedQueryOptions(params).queryKey;
const rows = (params: Parameters<typeof getWavesFeedQueryOptions>[0]) =>
  queryClient
    .getQueryData<InfiniteData<WaveEntry[]>>(list(params))
    ?.pages.map((page) => page.map(({ permlink }) => permlink));

const post = async (variables = {}) => {
  const { result } = renderHook(() => useWaveCreate(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
  });
  await act(async () => {
    await result.current.mutateAsync({ host: "ecency.waves", raw: "hi", ...variables });
  });
};

const own = { observer: "alice" };
const others = [
  {},
  { observer: "bob" },
  { observer: "alice", tag: "tea" },
  { observer: "alice", following: "alice" },
  { observer: "alice", containers: ["peak.snaps"] }
];

beforeEach(() => {
  queryClient.clear();
  const pages = [[mockEntry({ permlink: "first" })], [mockEntry({ permlink: "older" })]];
  [own, ...others].forEach((params) =>
    queryClient.setQueryData(list(params), { pages, pageParams: [undefined, "c"] } as any)
  );
});

describe("a wave that was just posted", () => {
  it("is on top of the list its author sees, with the container it went to", async () => {
    await post();
    expect(rows(own)).toEqual([["wave-new", "first"], ["older"]]);
    const [[row]] = queryClient.getQueryData<InfiniteData<WaveEntry[]>>(list(own))!.pages;
    expect(row.host).toBe("ecency.waves");
  });

  it("is not in the lists it may not belong to", async () => {
    const latest = getWavesLatestFeedQueryOptions(own).queryKey;
    queryClient.setQueryData(latest, [mockEntry({ permlink: "first" })] as any);
    await post();
    others.forEach((params) => expect(rows(params)).toEqual([["first"], ["older"]]));
    expect(queryClient.getQueryData<WaveEntry[]>(latest)).toHaveLength(1);
  });

  it("is there once when the list knows it already, and an edit adds nothing", async () => {
    await post();
    await post();
    expect(rows(own)).toEqual([["wave-new", "first"], ["older"]]);

    queryClient.setQueryData(list(own), { pages: [[]], pageParams: [undefined] } as any);
    await post({ editingEntry: posted });
    expect(rows(own)).toEqual([[]]);
  });
});
