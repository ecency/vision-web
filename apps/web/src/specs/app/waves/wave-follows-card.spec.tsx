import { render } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { createTestQueryClient } from "@/specs/test-utils";

const { board, picks } = vi.hoisted(() => ({
  board: { current: [] as { _id: string }[] },
  picks: { n: 0 }
}));
vi.mock("@/features/shared", () => ({
  FollowControls: () => null,
  ProfileLink: ({ username }: { username: string }) => <a>{username}</a>,
  UserAvatar: () => null
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getDiscoverLeaderboardQueryOptions: () => ({
    queryKey: ["board", board.current.length],
    queryFn: async () => board.current,
    initialData: board.current,
    staleTime: Infinity
  })
}));

import { WaveFollowsCard } from "@/app/waves/_components/wave-follows-card";

const shown = (...names: string[]) => {
  board.current = names.map((_id) => ({ _id }));
  const { container } = render(
    <QueryClientProvider client={createTestQueryClient()}>
      <WaveFollowsCard />
    </QueryClientProvider>
  );
  return [...container.querySelectorAll("a")].map((a) => a.textContent);
};

afterEach(() => void vi.restoreAllMocks());
beforeEach(() => {
  picks.n = 0;
  // A card that never stops picking fails here, it does not hang the run.
  const random = crypto.getRandomValues.bind(crypto);
  vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
    if (++picks.n > 10_000) throw new Error("picks for ever");
    return random(array);
  });
  vi.mocked(useActiveAccount).mockReturnValue({
    username: "alice",
    activeUser: { username: "alice" }
  } as any);
});

it.each([
  [["alice"], []],
  [["alice", "bob"], ["bob"]],
  [
    ["a", "b", "alice", "c", "d"],
    ["a", "b", "c", "d"]
  ],
  [["bob"], ["bob"]],
  [[], []]
])("shows everybody but the viewer from a short board of %j", (names, expected) => {
  expect(shown(...names).sort()).toEqual(expected);
});

it("shows five different ones of a long board, never the viewer", () => {
  const names = Array.from({ length: 30 }, (_, i) => `user${i}`);
  const rows = shown("alice", ...names);
  expect(new Set(rows).size).toBe(5);
  expect(rows).not.toContain("alice");
});
