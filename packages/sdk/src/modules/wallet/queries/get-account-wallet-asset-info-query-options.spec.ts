import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryObserver, queryOptions } from "@tanstack/react-query";
import { getQueryClient } from "@/modules/core";

const portfolio = vi.hoisted(() => ({ wallets: [] as Array<Record<string, unknown>> }));
const pointsInfo = vi.hoisted(() => vi.fn());
const hiveInfo = vi.hoisted(() => vi.fn());
const currencyRate = vi.hoisted(() => vi.fn());
const callRPC = vi.hoisted(() => vi.fn());

vi.mock("@/modules/core/hive-tx", async (original) => ({
  ...(await original<typeof import("@/modules/core/hive-tx")>()),
  callRPC,
}));

vi.mock("./get-portfolio-query-options", () => ({
  getPortfolioQueryOptions: (username: string, currency: string) =>
    queryOptions({
      queryKey: ["test-portfolio", username, currency],
      queryFn: async () => ({ username, wallets: portfolio.wallets }),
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

vi.mock("@/modules/market", () => ({ getCurrencyRate: currencyRate }));

import { getAccountWalletAssetInfoQueryOptions } from "./get-account-wallet-asset-info-query-options";
import { getHbdAssetGeneralInfoQueryOptions } from "./get-hbd-asset-general-info-query-options";
import { getHivePowerAssetGeneralInfoQueryOptions } from "./get-hive-power-asset-general-info-query-options";

function item(symbol: string, fiatRate: number | undefined, balance = 1000) {
  return {
    name: symbol,
    symbol,
    layer: symbol === "POINTS" ? "points" : "hive",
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
      vi.spyOn(getQueryClient(), "ensureQueryData").mockResolvedValue([]);
      portfolio.wallets = [{ ...item("BTC", 90000, 0), layer: "chain", error: "timed out" }];
      await expect(assetInfo("BTC")).rejects.toThrow();
      portfolio.wallets = [{ ...item("BTC", 90000, 0), layer: "chain" }];
      getQueryClient().removeQueries({ queryKey: ["test-portfolio"] });
      expect((await assetInfo("BTC"))?.accountBalance).toBe(0);
      vi.mocked(getQueryClient().ensureQueryData).mockRestore();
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
