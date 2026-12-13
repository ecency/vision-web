import { describe, it, expect, vi, beforeEach } from "vitest";
import { queryOptions } from "@tanstack/react-query";
import { getQueryClient } from "@/modules/core";

const points = vi.hoisted(() => ({ answer: vi.fn() }));

vi.mock("./get-points-query-options", () => ({
  getPointsQueryOptions: (username: string) =>
    queryOptions({ queryKey: ["test-points", username], queryFn: points.answer, retry: false }),
}));

import { getPointsAssetGeneralInfoQueryOptions } from "./get-points-asset-general-info-query-options";

describe("getPointsAssetGeneralInfoQueryOptions", () => {
  beforeEach(() => {
    getQueryClient().clear();
    points.answer.mockReset().mockResolvedValue({ points: "1234.500", uPoints: "0.000" });
  });

  it("reports the balance with no fiat price", async () => {
    const info = await getQueryClient().fetchQuery(getPointsAssetGeneralInfoQueryOptions("alice"));
    expect(info.accountBalance).toBe(1234.5);
    expect(info.price).toBe(0);
  });

  it("reports a zero balance for an empty points answer", async () => {
    points.answer.mockResolvedValue({});
    const info = await getQueryClient().fetchQuery(getPointsAssetGeneralInfoQueryOptions("alice"));
    expect(info.accountBalance).toBe(0);
    expect(info.price).toBe(0);
  });

  it("reports a zero balance when the points read fails", async () => {
    points.answer.mockRejectedValue(new Error("points down"));
    const info = await getQueryClient().fetchQuery(getPointsAssetGeneralInfoQueryOptions("alice"));
    expect(info.accountBalance).toBe(0);
    expect(info.price).toBe(0);
  });
});
