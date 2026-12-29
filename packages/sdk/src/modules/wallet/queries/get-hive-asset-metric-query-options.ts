import { infiniteQueryOptions } from "@tanstack/react-query";
import type { HiveMarketMetric } from "../types";
import { callRPC } from "@/modules/core/hive-tx";

/** The chain has its times in UTC, without a zone. */
function formatDate(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "");
}

function subtractSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() - seconds * 1000);
}

export function getHiveAssetMetricQueryOptions(bucketSeconds = 86_400) {
  return infiniteQueryOptions({
    queryKey: ["assets", "hive", "metrics", bucketSeconds],
    queryFn: async ({ pageParam: [startDate, endDate] }) => {
      const apiData: HiveMarketMetric[] = await callRPC("condenser_api.get_market_history", [bucketSeconds, formatDate(startDate), formatDate(endDate)]
      );

      return apiData.map(({ hive, non_hive, open }) => ({
        close: non_hive.close / hive.close,
        open: non_hive.open / hive.open,
        low: non_hive.low / hive.low,
        high: non_hive.high / hive.high,
        volume: hive.volume,
        time: new Date(`${open}Z`),
      }));
    },
    initialPageParam: [
      subtractSeconds(new Date(), Math.max(100 * bucketSeconds, 28_800)),
      new Date(),
    ],
    getNextPageParam: (lastPage, __, [prevStartDate]) =>
      lastPage.length === 0
        ? undefined
        : [
            subtractSeconds(prevStartDate, Math.max(100 * bucketSeconds, 28_800)),
            subtractSeconds(prevStartDate, bucketSeconds),
          ],
  });
}
