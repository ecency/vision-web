import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

const holder = vi.hoisted(() => ({ client: undefined as unknown }));
vi.mock("@ecency/sdk", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getQueryClient: () => holder.client
}));

import { getHiveEngineTokensBalancesQueryOptions } from "@ecency/sdk";
import { invalidateWalletQueries } from "@/features/wallet/utils/invalidate-wallet-queries";
import { createWebBroadcastAdapter } from "@/providers/sdk/web-broadcast-adapter";

// Most lists of the SDK name the balance of an asset before the portfolio, out of which it is read.
describe("refreshing after a broadcast", () => {
  const PORTFOLIO = ["wallet", "portfolio", "v2", "alice"];
  const BALANCE = ["ecency-wallets", "asset-info", "alice"];
  let stop: () => void;
  afterEach(() => stop());

  it("shows the new balance, although the portfolio in the cache still counts as fresh", async () => {
    const client = new QueryClient();
    holder.client = client;
    let onChain = 10;
    stop = new QueryObserver(client, {
      queryKey: [...BALANCE, "HIVE"],
      queryFn: () =>
        client.fetchQuery({ queryKey: PORTFOLIO, queryFn: async () => onChain, staleTime: 60_000 })
    }).subscribe(() => {});
    await vi.waitFor(() => expect(client.getQueryData([...BALANCE, "HIVE"])).toBe(10));
    onChain = 15;

    await createWebBroadcastAdapter().invalidateQueries!([BALANCE, undefined as never, PORTFOLIO]);

    expect(client.getQueryData([...BALANCE, "HIVE"])).toBe(15);
  });

  it("reads the portfolio anew the second time as well, for an operation that took longer", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    let onChain = 10;
    stop = new QueryObserver(client, {
      queryKey: [...BALANCE, "HIVE"],
      queryFn: () =>
        client.fetchQuery({ queryKey: PORTFOLIO, queryFn: async () => onChain, staleTime: 60_000 })
    }).subscribe(() => {});
    await vi.advanceTimersByTimeAsync(10);
    expect(client.getQueryData([...BALANCE, "HIVE"])).toBe(10);

    invalidateWalletQueries(client, "alice");
    onChain = 15;
    await vi.advanceTimersByTimeAsync(6500);
    expect(client.getQueryData([...BALANCE, "HIVE"])).toBe(15);
    vi.useRealTimers();
  });

  it("reads the tokens of the side chain again too, for a swap", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    let onChain = 100;
    const { queryKey } = getHiveEngineTokensBalancesQueryOptions("alice");
    const queryFn = async () => onChain;
    stop = new QueryObserver<number>(client, { queryKey, queryFn }).subscribe(() => {});
    await vi.advanceTimersByTimeAsync(10);

    invalidateWalletQueries(client, "alice");
    onChain = 10;
    await vi.advanceTimersByTimeAsync(6500);
    expect(client.getQueryData(queryKey)).toBe(10);
    vi.useRealTimers();
  });

  it("looks once more later, for a side chain that is behind", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    let onChain = 100;
    const { queryKey } = getHiveEngineTokensBalancesQueryOptions("alice");
    const queryFn = vi.fn(async () => onChain);
    stop = new QueryObserver<number>(client, { queryKey, queryFn }).subscribe(() => {});
    await vi.advanceTimersByTimeAsync(10);

    invalidateWalletQueries(client, "alice");
    await vi.advanceTimersByTimeAsync(10_000);
    onChain = 10;
    await vi.advanceTimersByTimeAsync(11_000);
    expect(client.getQueryData(queryKey)).toBe(10);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(queryFn).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it("shows what it finds then on the wallet page too, which reads it out of the portfolio", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    let onChain = 100;
    stop = new QueryObserver(client, {
      queryKey: [...BALANCE, "LEO"],
      queryFn: () =>
        client.fetchQuery({ queryKey: PORTFOLIO, queryFn: async () => onChain, staleTime: 60_000 })
    }).subscribe(() => {});
    await vi.advanceTimersByTimeAsync(10);

    invalidateWalletQueries(client, "alice");
    await vi.advanceTimersByTimeAsync(10_000);
    onChain = 10;
    await vi.advanceTimersByTimeAsync(11_000);
    expect(client.getQueryData([...BALANCE, "LEO"])).toBe(10);
    vi.useRealTimers();
  });

  it("takes a predicate as well", async () => {
    const client = new QueryClient();
    holder.client = client;
    const read = vi.fn(async () => 1);
    stop = new QueryObserver(client, { queryKey: ["posts", "a"], queryFn: read }).subscribe(() => {});
    await vi.waitFor(() => expect(client.getQueryData(["posts", "a"])).toBe(1));

    await createWebBroadcastAdapter().invalidateQueries!([
      { predicate: (query: { queryKey: unknown[] }) => query.queryKey[0] === "posts" }
    ] as never);

    expect(read).toHaveBeenCalledTimes(2);
  });
});
