import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryObserver, queryOptions } from "@tanstack/react-query";
import { getQueryClient } from "@/modules/core";

const portfolio = vi.hoisted(() => ({
  wallets: [] as Array<Record<string, unknown>>,
  staleTime: 0,
}));
const pointsInfo = vi.hoisted(() => vi.fn());
const hiveInfo = vi.hoisted(() => vi.fn());
const currencyRate = vi.hoisted(() => vi.fn());
const callRPC = vi.hoisted(() => vi.fn());
const engineBalances = vi.hoisted(() => vi.fn(async () => [] as Array<{ symbol: string }>));
const engineMetadata = vi.hoisted(() => vi.fn());
/** the prices the side chain knows: none */
const engineMarket = vi.hoisted(() => vi.fn(async () => []));

vi.mock("@/modules/core/hive-tx", async (original) => ({
  ...(await original<typeof import("@/modules/core/hive-tx")>()),
  callRPC,
}));

vi.mock("./get-portfolio-query-options", () => ({
  getPortfolioQueryOptions: (username: string, currency: string) =>
    queryOptions({
      queryKey: ["test-portfolio", username, currency],
      queryFn: async () => ({ username, wallets: portfolio.wallets }),
      staleTime: portfolio.staleTime,
    }),
}));

vi.mock("@/modules/points/queries", () => ({
  getPointsAssetGeneralInfoQueryOptions: (username: string) =>
    queryOptions({ queryKey: ["test-points-info", username], queryFn: pointsInfo }),
}));

vi.mock("./get-hive-asset-general-info-query-options", () => ({
  getHiveAssetGeneralInfoQueryOptions: (username: string) =>
    queryOptions({ queryKey: ["test-hive-info", username], queryFn: hiveInfo }),
}));

vi.mock("@/modules/hive-engine/requests", async (original) => ({
  ...(await original<object>()),
  getHiveEngineTokensBalances: engineBalances,
  getHiveEngineTokensMetadata: engineMetadata,
  getHiveEngineTokensMarket: engineMarket,
}));

vi.mock("@/modules/market", () => ({ getCurrencyRate: currencyRate }));

import { getAccountWalletAssetInfoQueryOptions } from "./get-account-wallet-asset-info-query-options";
import {
  getHiveEngineTokenGeneralInfoQueryOptions,
  getHiveEngineTokensBalancesQueryOptions,
} from "@/modules/hive-engine/queries";
import { getHbdAssetGeneralInfoQueryOptions } from "./get-hbd-asset-general-info-query-options";
import { getHivePowerAssetGeneralInfoQueryOptions } from "./get-hive-power-asset-general-info-query-options";

function item(symbol: string, fiatRate: number | undefined, balance = 1000) {
  return {
    name: symbol,
    symbol,
    layer: symbol === "POINTS" ? "points" : symbol === "LEO" ? "engine" : "hive",
    balance,
    fiatRate,
    currency: "usd",
    precision: 3,
    liquid: balance,
  };
}

async function assetInfo(asset: string, currency = "usd") {
  return getQueryClient().fetchQuery(
    getAccountWalletAssetInfoQueryOptions("alice", asset, { currency })
  );
}

describe("getAccountWalletAssetInfoQueryOptions", () => {
  beforeEach(() => {
    getQueryClient().clear();
    vi.clearAllMocks();
    portfolio.staleTime = 0;
    pointsInfo.mockResolvedValue({ name: "POINTS", title: "Ecency Points", price: 0, accountBalance: 1000 });
    hiveInfo.mockResolvedValue({ name: "HIVE", title: "Hive", price: 0.0288, accountBalance: 10 });
    currencyRate.mockResolvedValue(0.9);
  });

  describe("POINTS has no fiat price", () => {
    it.each([
      ["a rate", 0.002],
      ["a zero rate", 0],
      ["no rate", undefined],
    ])("price is 0 when the portfolio sends %s", async (_label, rate) => {
      portfolio.wallets = [item("POINTS", rate)];
      const info = await assetInfo("POINTS");
      expect(info?.price).toBe(0);
      expect(info?.accountBalance).toBe(1000);
    });

    it("matches the asset case-insensitively", async () => {
      portfolio.wallets = [item("POINTS", 0.002)];
      const info = await assetInfo("points");
      expect(info?.price).toBe(0);
    });

    it("does not fall back to another source for a POINTS price", async () => {
      portfolio.wallets = [item("POINTS", 0)];
      await assetInfo("POINTS");
      expect(pointsInfo).not.toHaveBeenCalled();
    });

    it("stays 0 in a non-USD currency", async () => {
      portfolio.wallets = [item("POINTS", 0.002)];
      const info = await assetInfo("POINTS", "eur");
      expect(info?.price).toBe(0);
    });

    it("uses the points query for the balance when the portfolio has no POINTS", async () => {
      portfolio.wallets = [];
      const info = await assetInfo("POINTS");
      expect(info?.price).toBe(0);
      expect(info?.accountBalance).toBe(1000);
    });
  });

  describe("other assets keep their prices", () => {
    it("uses the portfolio rate", async () => {
      portfolio.wallets = [item("HIVE", 0.0288, 10)];
      const info = await assetInfo("HIVE");
      expect(info?.price).toBe(0.0288);
      expect(hiveInfo).not.toHaveBeenCalled();
    });

    it("gives no price rather than one in the wrong currency", async () => {
      portfolio.wallets = [item("HIVE", 0, 10)];
      currencyRate.mockRejectedValue(new Error("down"));
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const info = await assetInfo("HIVE", "rub");
      expect(info?.price).toBe(0);
      expect(info?.accountBalance).toBe(10);
    });

    it("takes no zero for a wallet that did not answer in time", async () => {
      const timedOut = { ...item("BTC", 90000, 0), layer: "chain", error: "timed out" };
      portfolio.wallets = [timedOut];
      await expect(assetInfo("BTC")).rejects.toThrow("balance");
      // Nor one of another wallet, when one of them has an answer.
      portfolio.wallets = [timedOut, { ...item("BTC", 90000, 2), layer: "chain" }];
      getQueryClient().removeQueries({ queryKey: ["test-portfolio"] });
      expect((await assetInfo("BTC"))?.accountBalance).toBe(2);
      portfolio.wallets = [{ ...item("BTC", 90000, 0), layer: "chain" }];
      getQueryClient().removeQueries({ queryKey: ["test-portfolio"] });
      expect((await assetInfo("BTC"))?.accountBalance).toBe(0);
    });

    it("takes the coin, not a token of the side chain with the same symbol", async () => {
      const token = { ...item("BTC", 0, 777), layer: "engine" };
      const coin = { ...item("BTC", 90000, 2), layer: "chain" };
      portfolio.wallets = [token, coin];
      expect((await assetInfo("BTC"))?.accountBalance).toBe(2);
      portfolio.wallets = [token, { ...coin, balance: 0, error: "timed out" }];
      await expect(assetInfo("BTC")).rejects.toThrow("balance");
    });

    it.each(["HIVE", "HP", "HBD", "POINTS"])("keeps the balance of %s when an external wallet has that name", async (asset) => {
      const wallet = { ...item(asset, 1, 999), layer: "chain" };
      portfolio.wallets = [item(asset, 1, 50), wallet];
      expect((await assetInfo(asset))?.accountBalance).toBe(50);
      getQueryClient().clear();
      portfolio.wallets = [item(asset, 1, 50), { ...wallet, balance: 0, error: "timed out" }];
      expect((await assetInfo(asset))?.accountBalance).toBe(50);
    });

    it("asks for the portfolio anew when a wallet did not answer in time", async () => {
      // As it is in the app: without a word about it, it is not read again for a minute.
      portfolio.staleTime = 60_000;
      portfolio.wallets = [{ ...item("BTC", 90000, 0), layer: "chain", error: "timed out" }];
      const client = new QueryClient({ defaultOptions: { queries: { retry: 3, retryDelay: 200 } } });
      const observer = new QueryObserver(client, getAccountWalletAssetInfoQueryOptions("alice", "BTC"));
      const stop = observer.subscribe(() => {});
      await vi.waitFor(() => expect(observer.getCurrentResult().failureCount).toBe(1));
      portfolio.wallets = [{ ...item("BTC", 90000, 2), layer: "chain" }];
      await vi.waitFor(() => expect(observer.getCurrentResult().data?.accountBalance).toBe(2));
      stop();
    });

    it("does not take a token of the side chain for the coin of a wallet that did not answer", async () => {
      const { queryKey } = getHiveEngineTokensBalancesQueryOptions("alice");
      getQueryClient().setQueryData(queryKey, [{ symbol: "BTC", balance: "777" }] as never);
      portfolio.wallets = [{ ...item("BTC", 90000, 0), layer: "chain", error: "timed out" }];
      await expect(assetInfo("BTC")).rejects.toThrow("balance");
    });

    it("asks the side chain again after a list that was outdated meanwhile", async () => {
      const { queryKey } = getHiveEngineTokensBalancesQueryOptions("alice");
      portfolio.wallets = [];
      getQueryClient().setQueryData(queryKey, []);
      await expect(assetInfo("LEO")).rejects.toThrow("LEO");
      expect(engineBalances).not.toHaveBeenCalled();
      await getQueryClient().invalidateQueries({ queryKey });
      await expect(assetInfo("LEO")).rejects.toThrow("LEO");
      expect(engineBalances).toHaveBeenCalledTimes(1);
    });

    it("takes the balance of the portfolio also when nobody knows a price", async () => {
      portfolio.wallets = [item("HIVE", 0, 40)];
      hiveInfo.mockResolvedValue({ name: "HIVE", title: "Hive", price: 0, accountBalance: 100 });
      const info = await assetInfo("HIVE");
      expect(info?.accountBalance).toBe(40);
      expect(info?.price).toBe(0);
    });

    it("is read again on the next page when it was outdated meanwhile", async () => {
      // The defaults of the web app.
      const client = new QueryClient({
        defaultOptions: { queries: { staleTime: 60_000, refetchOnMount: false } },
      });
      const options = getAccountWalletAssetInfoQueryOptions("alice", "HIVE");
      const balance = () => client.getQueryData(options.queryKey)?.accountBalance;
      const look = () => new QueryObserver(client, options).subscribe(() => {});
      portfolio.wallets = [item("HIVE", 1, 50)];
      const leave = look();
      await vi.waitFor(() => expect(balance()).toBe(50));
      leave();

      portfolio.wallets = [item("HIVE", 1, 60)];
      await client.invalidateQueries({ queryKey: options.queryKey });
      look()();
      await vi.waitFor(() => expect(balance()).toBe(60));
    });

    it("keeps the balance of the portfolio when nobody knows a price", async () => {
      portfolio.wallets = [item("HIVE", 0, 10)];
      hiveInfo.mockRejectedValue(new Error("not read"));
      const info = await assetInfo("HIVE");
      expect(info?.accountBalance).toBe(10);
      expect(info?.price).toBe(0);
    });

    it.each(["balances", "price"])(
      "keeps the balance of the portfolio when the side chain gives no %s",
      async (missing) => {
        portfolio.wallets = [item("LEO", 0, 10)];
        if (missing === "price") {
          engineBalances.mockResolvedValueOnce([{ symbol: "LEO" }]);
        } else {
          engineBalances.mockRejectedValueOnce(new Error("not read"));
        }
        engineMetadata.mockRejectedValue(new Error("not read"));
        const info = await assetInfo("LEO");
        expect(info?.accountBalance).toBe(10);
        expect(info?.price).toBe(0);
      }
    );

    it.each([
      ["does not answer", () => engineBalances.mockRejectedValueOnce(new Error("not read"))],
      ["has no such token", () => engineBalances.mockResolvedValueOnce([])],
      ["knows no price", () => engineBalances.mockResolvedValueOnce([{ symbol: "LEO" }])],
    ])("keeps the price it knew when the side chain %s", async (_, sideChain) => {
      engineMetadata.mockRejectedValue(new Error("not read"));
      const read = () =>
        getQueryClient().fetchQuery({
          ...getAccountWalletAssetInfoQueryOptions("alice", "LEO", { currency: "eur" }),
          staleTime: 0,
        });
      portfolio.wallets = [item("LEO", 0.5, 10)];
      expect((await read())?.price).toBe(0.5);
      portfolio.wallets = [item("LEO", 0, 9)];
      sideChain();
      expect(await read()).toMatchObject({ accountBalance: 9, price: 0.5 });
    });

    it("keeps the price it knew when neither the portfolio nor the rate of the currency is there", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const read = () =>
        getQueryClient().fetchQuery({
          ...getAccountWalletAssetInfoQueryOptions("alice", "HIVE", { currency: "eur" }),
          staleTime: 0,
        });
      portfolio.wallets = [];
      expect((await read())?.price).toBeCloseTo(0.0288 * 0.9, 6);
      currencyRate.mockRejectedValue(new Error("down"));
      expect((await read())?.price).toBeCloseTo(0.0288 * 0.9, 6);
    });

    it("gives the HIVE of the side chain the price of HIVE", async () => {
      // The side chain has no market for it: everything there is priced in it.
      portfolio.wallets = [{ ...item("SWAP.HIVE", 0, 12), layer: "engine" }];
      engineBalances.mockResolvedValueOnce([{ symbol: "SWAP.HIVE" }]);
      engineMetadata.mockResolvedValue([]);
      expect(await assetInfo("SWAP.HIVE")).toMatchObject({ accountBalance: 12, price: 0.0288 });
    });

    it("reads the balances and the price of a token again once they are outdated", async () => {
      const client = getQueryClient();
      const read = () =>
        client.fetchQuery({ ...getHiveEngineTokenGeneralInfoQueryOptions("alice", "LEO"), staleTime: 0 });
      engineMetadata.mockResolvedValue([]);
      engineBalances.mockResolvedValueOnce([{ symbol: "LEO", balance: "5" }] as never);
      engineMarket.mockResolvedValueOnce([{ symbol: "LEO", lastPrice: "2" }] as never);
      expect(await read()).toMatchObject({ accountBalance: 5, price: 0.0576 });

      await client.invalidateQueries({ queryKey: ["assets", "hive-engine"] });
      engineBalances.mockResolvedValueOnce([{ symbol: "LEO", balance: "3" }] as never);
      engineMarket.mockResolvedValueOnce([{ symbol: "LEO", lastPrice: "4" }] as never);
      expect(await read()).toMatchObject({ accountBalance: 3, price: 0.1152 });

      // The last price is better than none.
      await client.invalidateQueries({ queryKey: ["assets", "hive-engine"] });
      engineBalances.mockResolvedValueOnce([{ symbol: "LEO", balance: "2" }] as never);
      engineMarket.mockRejectedValueOnce(new Error("not read"));
      expect(await read()).toMatchObject({ accountBalance: 2, price: 0.1152 });
    });

    it("does not give the price of a coin to a token with the same symbol", async () => {
      const read = () =>
        getQueryClient().fetchQuery({
          ...getAccountWalletAssetInfoQueryOptions("alice", "BTC"),
          staleTime: 0,
        });
      portfolio.wallets = [{ ...item("BTC", 90000, 2), layer: "chain" }];
      expect((await read())?.price).toBe(90000);
      // The wallet was removed, the token was switched on.
      portfolio.wallets = [{ ...item("BTC", 0, 777), layer: "engine" }];
      expect(await read()).toMatchObject({ accountBalance: 777, price: 0 });
      engineBalances.mockResolvedValueOnce([{ symbol: "BTC" }]);
      engineMetadata.mockRejectedValue(new Error("not read"));
      getQueryClient().removeQueries({ predicate: ({ queryKey }) => queryKey[1] !== "asset-info" });
      getQueryClient().setQueryData(
        getAccountWalletAssetInfoQueryOptions("alice", "BTC").queryKey,
        (info) => info && { ...info, layer: "chain", price: 90000 }
      );
      expect(await read()).toMatchObject({ accountBalance: 777, price: 0 });
    });

    it("keeps the price of a token that the portfolio leaves out once", async () => {
      const read = () =>
        getQueryClient().fetchQuery({
          ...getAccountWalletAssetInfoQueryOptions("alice", "LEO"),
          staleTime: 0,
        });
      portfolio.wallets = [item("LEO", 0.5, 10)];
      expect((await read())?.price).toBe(0.5);
      // The portfolio calls its layer "engine", the side chain "ENGINE".
      const { queryKey } = getHiveEngineTokenGeneralInfoQueryOptions("alice", "LEO");
      getQueryClient().setQueryData(queryKey, { name: "LEO", title: "", price: 0, accountBalance: 9, layer: "ENGINE", parts: [] });
      engineBalances.mockResolvedValueOnce([{ symbol: "LEO" }]);
      portfolio.wallets = [];
      expect(await read()).toMatchObject({ accountBalance: 9, price: 0.5 });
      portfolio.wallets = [item("LEO", 0, 8)];
      expect(await read()).toMatchObject({ accountBalance: 8, price: 0.5 });
    });

    it("takes nothing of a token for a coin with the same symbol", async () => {
      const read = () =>
        getQueryClient().fetchQuery({
          ...getAccountWalletAssetInfoQueryOptions("alice", "BTC"),
          staleTime: 0,
        });
      const { queryKey } = getHiveEngineTokenGeneralInfoQueryOptions("alice", "BTC");
      getQueryClient().setQueryData(queryKey, { name: "BTC", title: "", price: 0.001, accountBalance: 777, layer: "ENGINE", parts: [] });
      engineBalances.mockResolvedValue([{ symbol: "BTC" }]);
      const coin = { ...item("BTC", 90000, 2), layer: "chain" };
      portfolio.wallets = [{ ...coin, fiatRate: 0 }];
      expect(await read()).toMatchObject({ accountBalance: 2, price: 0 });
      portfolio.wallets = [coin];
      expect(await read()).toMatchObject({ accountBalance: 2, price: 90000 });
      // The portfolio did not come.
      portfolio.wallets = [];
      await expect(read()).rejects.toThrow("balance");
      engineBalances.mockResolvedValue([]);
    });

    it("has the balance of a token whose details can not be read", async () => {
      engineBalances.mockResolvedValueOnce([{ symbol: "LEO", balance: "5", stake: "1" }] as never);
      engineMetadata.mockRejectedValue(new Error("503"));
      const { queryKey, queryFn } = getHiveEngineTokenGeneralInfoQueryOptions("alice", "LEO");
      getQueryClient().removeQueries({ queryKey });
      expect(await getQueryClient().fetchQuery({ queryKey, queryFn } as never)).toMatchObject({
        accountBalance: 6,
        title: "LEO",
      });
      engineMetadata.mockReset();
    });

    it("has no balance of a token that neither knows", async () => {
      portfolio.wallets = [];
      engineBalances.mockRejectedValueOnce(new Error("not read"));
      await expect(assetInfo("LEO")).rejects.toThrow("not read");
    });

    it.each(["HIVE", "POINTS"])("has no balance of %s that nobody could read", async (asset) => {
      portfolio.wallets = [];
      hiveInfo.mockRejectedValue(new Error("not read"));
      pointsInfo.mockRejectedValue(new Error("not read"));
      await expect(assetInfo(asset)).rejects.toThrow("balance");
    });

    it("falls back to the asset query when the portfolio rate is 0", async () => {
      portfolio.wallets = [item("HIVE", 0, 10)];
      const info = await assetInfo("HIVE");
      expect(hiveInfo).toHaveBeenCalled();
      expect(info?.price).toBe(0.0288);
    });
  });
});

describe("the balance of an account that could not be read", () => {
  it.each(["HIVE", "HBD", "HP"])("is not a zero: %s", async (asset) => {
    getQueryClient().clear();
    callRPC.mockRejectedValue(new Error("node down"));
    const real = await vi.importActual<
      typeof import("./get-hive-asset-general-info-query-options")
    >("./get-hive-asset-general-info-query-options");
    const options = {
      HIVE: real.getHiveAssetGeneralInfoQueryOptions,
      HBD: getHbdAssetGeneralInfoQueryOptions,
      HP: getHivePowerAssetGeneralInfoQueryOptions,
    }[asset]!("alice");
    await expect(getQueryClient().fetchQuery(options as never)).rejects.toThrow("balance");
  });
});
