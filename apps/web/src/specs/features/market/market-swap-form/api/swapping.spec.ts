import { buildEngineSwapPayload, buildHiveSwapPayload, getMarketSwappingMethods, SwappingMethod } from "@/features/market/market-swap-form/api/swapping";
import { HiveMarketAsset } from "@/features/market/market-swap-form/market-pair";

describe("Swapping", function () {
  describe("buildHiveSwapPayload", function () {
    it("builds nothing for a minimum that rounds down to zero: the chain refuses it", function () {
      const build = (toAmount: string) =>
        buildHiveSwapPayload({
          fromAmount: "0.001",
          toAmount,
          fromAsset: HiveMarketAsset.HIVE,
          toAsset: HiveMarketAsset.HBD
        });
      expect(build("0.0009")).toBeNull();
      expect(build("0.001")?.minToReceive).toBe("0.001 HBD");
    });

    it("should build payload for selling HIVE (HIVE -> HBD)", function () {
      const payload = buildHiveSwapPayload({
        fromAmount: "1,111",
        toAmount: "2,111",
        fromAsset: HiveMarketAsset.HIVE,
        toAsset: HiveMarketAsset.HBD
      });

      expect(payload).not.toBeNull();
      expect(payload!.amountToSell).toBe("1111.000 HIVE");
      expect(payload!.minToReceive).toBe("2111.000 HBD");
      expect(payload!.fillOrKill).toBe(false);
      expect(payload!.expiration).toBeDefined();
      expect(payload!.orderId).toBeDefined();
      // Order ID should start with "9" (SWAP prefix)
      expect(payload!.orderId.toString()).toMatch(/^9/);
    });

    it("should build payload for selling HBD (HBD -> HIVE)", function () {
      const payload = buildHiveSwapPayload({
        fromAmount: "1,111",
        toAmount: "2,111",
        fromAsset: HiveMarketAsset.HBD,
        toAsset: HiveMarketAsset.HIVE
      });

      expect(payload).not.toBeNull();
      expect(payload!.amountToSell).toBe("1111.000 HBD");
      expect(payload!.minToReceive).toBe("2111.000 HIVE");
      expect(payload!.fillOrKill).toBe(false);
      expect(payload!.expiration).toBeDefined();
      expect(payload!.orderId).toBeDefined();
      expect(payload!.orderId.toString()).toMatch(/^9/);
    });

    it("should set expiration 27 days from now", function () {
      const before = new Date();
      before.setDate(before.getDate() + 27);

      const payload = buildHiveSwapPayload({
        fromAmount: "100",
        toAmount: "50",
        fromAsset: HiveMarketAsset.HIVE,
        toAsset: HiveMarketAsset.HBD
      });

      const after = new Date();
      after.setDate(after.getDate() + 27);

      const expirationDate = new Date(payload!.expiration);
      expect(expirationDate.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000);
      expect(expirationDate.getTime()).toBeLessThanOrEqual(after.getTime() + 1000);
    });

    it("should return null for unsupported asset", function () {
      const payload = buildHiveSwapPayload({
        fromAmount: "100",
        toAmount: "50",
        fromAsset: "UNKNOWN" as any,
        toAsset: HiveMarketAsset.HBD
      });

      expect(payload).toBeNull();
    });
  });

  describe("minimum to receive of a HIVE/HBD swap", function () {
    it.each([
      [HiveMarketAsset.HIVE, HiveMarketAsset.HBD, "2.3456789", "2.345 HBD"],
      [HiveMarketAsset.HBD, HiveMarketAsset.HIVE, "42.6319", "42.631 HIVE"],
      // 4.35 * 100 in floating point: 435, not 434.999
      [HiveMarketAsset.HIVE, HiveMarketAsset.HBD, "434.99999999999994", "435.000 HBD"]
    ])("%s to %s: %s asks for %s", function (fromAsset, toAsset, toAmount, expected) {
      const payload = buildHiveSwapPayload({ fromAmount: "10", toAmount, fromAsset, toAsset });
      expect(payload!.minToReceive).toBe(expected);
    });
  });

  describe("buildEngineSwapPayload", function () {
    it("sells at the worst bid the quote used", function () {
      expect(
        buildEngineSwapPayload({
          fromAsset: "LEO" as any,
          toAsset: "SWAP.HIVE" as any,
          fromAmount: "20",
          toAmount: "19",
          limitPrice: "0.9",
          engineTokenPrecision: 3
        })
      ).toEqual({ action: "sell", symbol: "LEO", quantity: "20.000", price: "0.90000000" });
    });

    it("buys at the worst ask the quote used", function () {
      expect(
        buildEngineSwapPayload({
          fromAsset: "SWAP.HIVE" as any,
          toAsset: "LEO" as any,
          fromAmount: "21",
          toAmount: "20",
          limitPrice: "1.1",
          engineTokenPrecision: 3
        })
      ).toEqual({ action: "buy", symbol: "LEO", quantity: "20.000", price: "1.10000000" });
    });
  });

  describe("getMarketSwappingMethods", function () {
    it("should return HIVE method for HIVE/HBD pairs", function () {
      const methods = getMarketSwappingMethods(HiveMarketAsset.HIVE, HiveMarketAsset.HBD);
      expect(methods).toEqual([SwappingMethod.HIVE]);
    });

    it("should return HIVE method for HBD/HIVE pairs", function () {
      const methods = getMarketSwappingMethods(HiveMarketAsset.HBD, HiveMarketAsset.HIVE);
      expect(methods).toEqual([SwappingMethod.HIVE]);
    });
  });
});
