import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invalidateTogether } from "./invalidate-after-broadcast";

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
