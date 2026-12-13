import { describe, it, expect, vi, beforeEach } from "vitest";
import { queryOptions } from "@tanstack/react-query";
import { getQueryClient } from "@/modules/core";

vi.mock("./get-points-query-options", () => ({
  getPointsQueryOptions: (username: string) =>
    queryOptions({
      queryKey: ["test-points", username],
      queryFn: async () => ({ points: "1234.500", uPoints: "0.000" }),
    }),
}));

import { getPointsAssetGeneralInfoQueryOptions } from "./get-points-asset-general-info-query-options";

describe("getPointsAssetGeneralInfoQueryOptions", () => {
  beforeEach(() => getQueryClient().clear());

  it("reports the balance with no fiat price", async () => {
    const info = await getQueryClient().fetchQuery(getPointsAssetGeneralInfoQueryOptions("alice"));
    expect(info.accountBalance).toBe(1234.5);
    expect(info.price).toBe(0);
  });
});
