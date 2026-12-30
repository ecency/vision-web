import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const callRPC = vi.hoisted(() => vi.fn());
vi.mock("@/modules/core/hive-tx", async (original) => ({
  ...(await original<typeof import("@/modules/core/hive-tx")>()),
  callRPC,
}));

import { getHiveAssetMetricQueryOptions } from "./get-hive-asset-metric-query-options";

const NOW = Date.UTC(2026, 11, 29, 10, 0, 0);
const zone = process.env.TZ;

beforeEach(() => {
  process.env.TZ = "America/Los_Angeles";
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  callRPC.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

const side = { high: 1, low: 1, open: 1, close: 1, volume: 1 };
const bucket = { id: 1, seconds: 3600, open: "2026-12-29T09:00:00", hive: side, non_hive: side };

it("asks in UTC, and reads the times of the chain as UTC", async () => {
  callRPC.mockResolvedValue([bucket]);
  const data = await new QueryClient().fetchInfiniteQuery(getHiveAssetMetricQueryOptions(3600));
  expect(callRPC).toHaveBeenCalledWith("condenser_api.get_market_history", [
    3600,
    "2026-12-25T06:00:00",
    "2026-12-29T10:00:00",
  ]);
  expect(data.pages[0][0].time.toISOString()).toBe("2026-12-29T09:00:00.000Z");
});

it("ends where the history starts", async () => {
  callRPC.mockResolvedValueOnce([bucket]).mockResolvedValueOnce([bucket]).mockResolvedValue([]);
  const data = await new QueryClient().fetchInfiniteQuery({
    ...getHiveAssetMetricQueryOptions(3600),
    pages: 10,
  });
  expect(data.pages.map((page) => page.length)).toEqual([1, 1, 0]);
});
