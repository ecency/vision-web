import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ updateDraft: vi.fn(async (..._args: unknown[]) => ({})) }));

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token"),
  ensureValidToken: vi.fn(async () => "mock-token")
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk")),
  EcencyAnalytics: { useRecordActivity: () => ({ mutateAsync: vi.fn() }) },
  updateDraft: h.updateDraft
}));
vi.mock("@/features/shared", () => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ username: "alice", activeUser: { username: "alice" } })
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/features/entry-management/entry-metadata-manager/get-dimensions-from-data-url", () => ({
  getDimensionsFromDataUrl: async () => [0, 0]
}));

import { useSaveDraftApi } from "@/app/submit/_api/save-draft";
import { PollsContext } from "@/app/submit/_hooks/polls-manager";
import type { Draft } from "@/entities";
import type { PollSnapshot } from "@/features/polls";

describe("updating a draft with a poll", () => {
  it("keeps the poll for the next save", async () => {
    const clearActivePoll = vi.fn();
    const activePoll = { title: "q", choices: ["a", "b"], endTime: new Date() } as unknown as PollSnapshot;
    const { result } = renderHook(() => useSaveDraftApi(), {
      wrapper: ({ children }: PropsWithChildren) => (
        <QueryClientProvider client={new QueryClient()}>
          <PollsContext.Provider value={{ activePoll, setActivePoll: vi.fn(), clearActivePoll }}>
            {children}
          </PollsContext.Provider>
        </QueryClientProvider>
      )
    });

    await act(async () => {
      await result.current.mutateAsync({
        title: "t",
        body: "b",
        tags: ["x"],
        editingDraft: { _id: "d1" } as Draft,
        beneficiaries: [],
        reward: "default",
        description: null
      });
    });

    expect((h.updateDraft.mock.calls[0][5] as { poll: unknown }).poll).toBe(activePoll);
    expect(clearActivePoll).not.toHaveBeenCalled();
  });
});
