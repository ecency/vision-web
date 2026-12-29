import { queryOptions } from "@tanstack/react-query";
import { HiveHbdStats, MarketCandlestickDataItem, MarketStatistics } from "../types";
import { callRPC } from "@/modules/core/hive-tx";

/**
 * Get combined HIVE/HBD statistics including price, 24h change, and volume
 */
export function getHiveHbdStatsQueryOptions() {
  return queryOptions({
    queryKey: ["market", "hive-hbd-stats"],
    queryFn: async () => {
      // Get current market statistics
      const stats = (await callRPC("condenser_api.get_ticker", [])) as MarketStatistics;

      // Get 24h market history
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 86400000); // 24 hours ago

      const formatDate = (date: Date) => {
        return date.toISOString().replace(/\.\d{3}Z$/, "");
      };

      // By the hour: a bucket of a day starts at midnight UTC, whatever the time is now.
      const hours = (await callRPC("condenser_api.get_market_history", [3600, formatDate(oneDayAgo), formatDate(now)]
      )) as MarketCandlestickDataItem[];

      // Calculate stats
      const price = +stats.latest;
      const open = hours[0] ? hours[0].non_hive.open / hours[0].hive.open : 0;
      const result: HiveHbdStats = {
        price,
        close: open,
        high: hours.length > 0 ? Math.max(...hours.map((h) => h.non_hive.high / h.hive.high)) : 0,
        low: hours.length > 0 ? Math.min(...hours.map((h) => h.non_hive.low / h.hive.low)) : 0,
        percent: open > 0 ? (price / open - 1) * 100 : 0,
        totalFromAsset: stats.hive_volume.split(" ")[0],
        totalToAsset: stats.hbd_volume.split(" ")[0],
      };

      return result;
    },
  });
}
