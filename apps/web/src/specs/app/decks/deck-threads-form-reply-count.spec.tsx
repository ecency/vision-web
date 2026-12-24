import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React, { type PropsWithChildren } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockEntry, mockFullAccount } from "@/specs/test-utils";
import type { Entry } from "@/entities";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/api/sdk-mutations", () => ({ useCommentMutation: () => ({ mutateAsync: send }) }));
vi.mock("@/features/polls", async () => ({ PollsContext: (await import("react")).createContext({}) }));
vi.mock("@/features/shared", () => ({ info: vi.fn(), error: vi.fn() }));
vi.mock("@/features/waves/components/wave-form/api/published-wave", async () => ({
  ...(await vi.importActual<object>("@/features/waves/components/wave-form/api/published-wave")),
  readPublishedWave: async (wave: Entry) => wave
}));

import { useThreadsApi } from "@/app/decks/_components/deck-threads-form/api/threads-api";
import { EcencyEntriesCacheManagement } from "@/core/caches";

const wave = mockEntry({ author: "bob", permlink: "w1", children: 2 });
let queryClient: QueryClient;
const cached = (children: number) =>
  EcencyEntriesCacheManagement.updateEntryQueryData([{ ...wave, children }], queryClient);
const count = () =>
  queryClient.getQueryData<Entry>(EcencyEntriesCacheManagement.getEntryQuery(wave).queryKey)?.children;

beforeEach(() => {
  send.mockReset();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cached(2);
  vi.mocked(useActiveAccount).mockReturnValue({
    username: "alice",
    activeUser: { username: "alice" },
    account: mockFullAccount({ name: "alice" }),
    isLoading: false
  } as any);
});

const reply = (editingEntry?: Entry) => {
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useThreadsApi(), { wrapper });
  return result.current.request(wave, "nice", editingEntry as any);
};

it("counts a reply once when the wave was read again before the answer came", async () => {
  send.mockImplementation(async () => cached(3));
  await reply();
  expect(count()).toBe(3);
});

it("counts every reply, and no edit of one", async () => {
  await reply();
  await reply();
  expect(count()).toBe(4);
  await reply({ ...mockEntry({ author: "alice", permlink: "re-1" }), container: wave } as any);
  expect(count()).toBe(4);
});
