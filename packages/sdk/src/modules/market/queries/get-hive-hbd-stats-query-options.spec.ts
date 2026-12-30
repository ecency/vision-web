import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const callRPC = vi.hoisted(() => vi.fn());
vi.mock("@/modules/core/hive-tx", async (original) => ({
  ...(await original<typeof import("@/modules/core/hive-tx")>()),
  callRPC,
}));

import { getHiveHbdStatsQueryOptions } from "./get-hive-hbd-stats-query-options";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 29, 0, 20);

/** What a trade at this price is in a bucket: HBD against HIVE, in thousandths. */
const at = (price: number) => ({ hive: 1000, non_hive: price * 1000 });
type Candle = { hoursAgo: number; open: number; high: number; low: number; close: number };
let candles: Candle[];
let latest: string;

const side = (name: "hive" | "non_hive", { open, high, low, close }: Candle) => ({
  open: at(open)[name],
  high: at(high)[name],
  low: at(low)[name],
  close: at(close)[name],
  volume: 1,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  callRPC.mockReset();
  callRPC.mockImplementation(async (method: string, params: any[]) => {
    if (method === "condenser_api.get_ticker") {
      return { latest, hive_volume: "5.000 HIVE", hbd_volume: "1.000 HBD" };
    }
    const [seconds, from, to] = params;
    // A bucket is as long as it was asked for: one of a day has all that is of the same day.
    const buckets = new Map<number, Candle[]>();
    for (const candle of candles) {
      const time = NOW - candle.hoursAgo * HOUR;
      const start = Math.floor(time / (seconds * 1000)) * seconds * 1000;
      buckets.set(start, [...(buckets.get(start) ?? []), candle]);
    }
    return [...buckets]
      .filter(([start]) => start >= Date.parse(`${from}Z`) && start < Date.parse(`${to}Z`))
      .sort(([a], [b]) => a - b)
      .map(([start, all]) => {
        const candle = {
          hoursAgo: 0,
          open: all[0].open,
          high: Math.max(...all.map((c) => c.high)),
          low: Math.min(...all.map((c) => c.low)),
          close: all[all.length - 1].close,
        };
        return {
          id: 1,
          seconds,
          open: new Date(start).toISOString().slice(0, 19),
          hive: side("hive", candle),
          non_hive: side("non_hive", candle),
        };
      });
  });
});
afterEach(() => void vi.useRealTimers());

const read = () => new QueryClient().fetchQuery(getHiveHbdStatsQueryOptions());

it.each([
  ["a fall by half", 0.1, 0.05, -50],
  ["a rise to the double", 0.05, 0.1, 100],
  ["a price that stayed", 0.1, 0.1, 0],
])("has %s against the price of a day ago", async (_name, open, now, percent) => {
  candles = [{ hoursAgo: 20, open, high: open, low: open, close: open }];
  latest = String(now);
  expect((await read()).percent).toBeCloseTo(percent, 6);
});

it("has the highest and the lowest price of the last 24 hours, not of the day so far", async () => {
  candles = [
    { hoursAgo: 30, open: 9, high: 9, low: 0.001, close: 9 },
    { hoursAgo: 22, open: 0.2, high: 0.21, low: 0.2, close: 0.2 },
    { hoursAgo: 10, open: 0.2, high: 0.3, low: 0.15, close: 0.2 },
    { hoursAgo: 0.1, open: 0.24, high: 0.25, low: 0.24, close: 0.25 },
  ];
  latest = "0.25";
  const stats = await read();
  expect(stats.high).toBeCloseTo(0.3, 6);
  expect(stats.low).toBeCloseTo(0.15, 6);
  expect(stats.percent).toBeCloseTo(25, 6);
  expect(stats).toMatchObject({ price: 0.25, totalFromAsset: "5.000", totalToAsset: "1.000" });
});

it("has no change without a trade", async () => {
  candles = [];
  latest = "0.25";
  expect(await read()).toMatchObject({ price: 0.25, percent: 0, high: 0, low: 0 });
});
