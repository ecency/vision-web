import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getWavesLatestFeedQueryOptions } from "@ecency/sdk";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mockEntry } from "@/specs/test-utils";
import type { WaveEntry } from "@/entities";

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getWavesLatestFeedQueryOptions: vi.fn()
}));
vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: { updateEntryQueryData: vi.fn() }
}));

import { useWavesAutoRefresh } from "@/app/waves/_hooks/use-waves-auto-refresh";

const row = (permlink: string, time: string) => {
  const { post_id: _, ...wave } = mockEntry({ permlink });
  return { ...wave, created: `2026-12-22T${time}+00:00` } as unknown as WaveEntry;
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const known = row("known", "10:00:00");
const refresh = (queryFn: () => Promise<WaveEntry[]>, list: WaveEntry[]) => {
  vi.mocked(getWavesLatestFeedQueryOptions).mockReturnValue({ queryKey: ["latest"], queryFn } as any);
  return renderHook((rows) => useWavesAutoRefresh(rows, "alice"), {
    initialProps: list,
    wrapper: ({ children }) => (
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    )
  });
};
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

it("offers what others posted since, and not the wave the reader has just posted", async () => {
  const server = [row("other", "10:02:00"), row("mine", "10:01:00"), known];
  // On top of the list by the clock of the reader's device, which is ahead.
  const mine = mockEntry({
    permlink: "mine",
    post_id: "uuid" as any,
    created: "2026-12-22T10:20:00"
  }) as unknown as WaveEntry;
  const list = [mine, known, row("older", "09:00:00")];

  const { result, rerender } = refresh(async () => server, list);
  await pass(100);

  expect(result.current.newWaves.map(({ permlink }) => permlink)).toEqual(["other"]);

  // Such as a wave of the reader that was found before it was added to the list.
  rerender([server[0], ...list]);
  expect(result.current.newWaves).toEqual([]);
});

it("looks again a minute after a request that failed", async () => {
  const latest = vi
    .fn(async () => [row("other", "10:02:00"), known])
    .mockResolvedValueOnce([known])
    .mockRejectedValueOnce(new Error("Failed to fetch"));
  const { result } = refresh(latest, [known]);
  const openedAt = result.current.now;
  await pass(100);
  await pass(60_000);
  expect(latest).toHaveBeenCalledTimes(2);

  await pass(60_000);
  expect(result.current.newWaves.map(({ permlink }) => permlink)).toEqual(["other"]);
  expect(result.current.now - openedAt).toBeGreaterThanOrEqual(120_000);
});

it("stops when the page is left, also while a request is failing", async () => {
  const latest = vi.fn(
    () => new Promise<WaveEntry[]>((_, reject) => setTimeout(() => reject(new Error("offline")), 1000))
  );
  const { unmount } = refresh(latest, [known]);
  await pass(100);
  unmount();
  await pass(120_000);
  expect(latest).toHaveBeenCalledTimes(1);
});
