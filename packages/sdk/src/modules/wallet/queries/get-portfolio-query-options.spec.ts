import { describe, it, expect, vi, afterEach } from "vitest";
import { getPortfolioQueryOptions, type PortfolioResponse } from "./get-portfolio-query-options";

// #2259: Ecency Points carry no fiat value, whatever rate the server sends.
function serve(wallets: Array<Record<string, unknown>>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ username: "alice", currency: "usd", wallets }) }))
  );
}

async function portfolio() {
  const options = getPortfolioQueryOptions("alice", "usd", true);
  return (options.queryFn as unknown as () => Promise<PortfolioResponse>)();
}

describe("getPortfolioQueryOptions", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("drops the fiat rate and fiat amounts of POINTS", async () => {
    serve([
      {
        name: "Ecency Points", symbol: "POINTS", layer: "points", balance: 1000, fiatRate: 0.002,
        pendingRewards: 5, pendingRewardsFiat: 0.01, liquid: 1000, liquidFiat: 2
      }
    ]);
    const [points] = (await portfolio()).wallets;
    expect(points.fiatRate).toBe(0);
    expect(points.liquidFiat).toBeUndefined();
    expect(points.pendingRewardsFiat).toBeUndefined();
    expect(points.balance).toBe(1000);
    expect(points.pendingRewards).toBe(5);
  });

  it("keeps the fiat fields of a token with the same symbol on another layer", async () => {
    serve([{ name: "Other Points", symbol: "POINTS", layer: "engine", balance: 10, fiatRate: 0.5, liquid: 10, liquidFiat: 5 }]);
    const [engine] = (await portfolio()).wallets;
    expect(engine.fiatRate).toBe(0.5);
    expect(engine.liquidFiat).toBe(5);
  });

  it("keeps the fiat fields of other assets", async () => {
    serve([{ name: "Hive", symbol: "HIVE", layer: "hive", balance: 10, fiatRate: 0.0288, liquid: 10, liquidFiat: 0.288 }]);
    const [hive] = (await portfolio()).wallets;
    expect(hive.fiatRate).toBe(0.0288);
    expect(hive.liquidFiat).toBe(0.288);
  });
});
