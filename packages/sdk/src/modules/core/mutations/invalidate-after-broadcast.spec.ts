import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invalidateAfterBroadcast, invalidateTogether } from "./invalidate-after-broadcast";

// The balance on a wallet page is read out of the portfolio in the cache, which counts as fresh for a minute.
describe("invalidateTogether", () => {
  const portfolioKey = ["wallet", "portfolio", "v2", "alice"];
  const balanceKey = ["ecency-wallets", "asset-info", "alice"];
  let client: QueryClient;
  let onChain: number;
  let stop: () => void;
  const readPortfolio = vi.fn(async () => onChain);
  const portfolio = { queryKey: [...portfolioKey, "usd"], queryFn: readPortfolio, staleTime: 60_000 };

  beforeEach(async () => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    onChain = 10;
    readPortfolio.mockClear();
    const balance = new QueryObserver(client, {
      queryKey: [...balanceKey, "HIVE", "usd"],
      queryFn: () => client.fetchQuery(portfolio)
    });
    stop = balance.subscribe(() => {});
    await vi.waitFor(() => expect(client.getQueryData([...balanceKey, "HIVE", "usd"])).toBe(10));
    onChain = 15;
  });
  afterEach(() => stop());

  it.each([
    ["the balance first", [balanceKey, portfolioKey]],
    ["the portfolio first", [portfolioKey, balanceKey]]
  ])("shows the new balance, with %s in the list", async (_name, keys) => {
    await invalidateTogether(client, keys);
    expect(client.getQueryData([...balanceKey, "HIVE", "usd"])).toBe(15);
    expect(readPortfolio).toHaveBeenCalledTimes(2);
  });

  it("also when the portfolio itself is on the page", async () => {
    const shown = new QueryObserver(client, portfolio);
    const stopShown = shown.subscribe(() => {});
    await invalidateTogether(client, [balanceKey, portfolioKey]);
    expect(client.getQueryData([...balanceKey, "HIVE", "usd"])).toBe(15);
    expect(shown.getCurrentResult().data).toBe(15);
    stopShown();
  });

  it("does not load what nobody looks at", async () => {
    const queryFn = vi.fn(async () => 1);
    await client.fetchQuery({ queryKey: ["other"], queryFn });
    await invalidateTogether(client, [["other"]]);
    expect(queryFn).toHaveBeenCalledTimes(1);
    expect(client.getQueryState(["other"])?.isInvalidated).toBe(true);
  });
});

describe("invalidateAfterBroadcast", () => {
  it.each([
    ["rejects", async () => Promise.reject(new Error("no node"))],
    [
      "throws",
      () => {
        throw new Error("no node");
      }
    ]
  ])("is not in the way of anything when the refresh %s", async (_name, invalidateQueries) => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      invalidateAfterBroadcast({ invalidateQueries } as never, "async", [["a"]]);
      await vi.advanceTimersByTimeAsync(4000);
      vi.useRealTimers();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(unhandled).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      process.off("unhandledRejection", unhandled);
      vi.useRealTimers();
      warn.mockRestore();
    }
  });
});
