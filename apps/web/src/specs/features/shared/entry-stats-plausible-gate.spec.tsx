import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";

// #1973: with Plausible turned off in the config the stats API answers 404,
// yet the post's eye button still queried it for every signed in reader.
const flags = vi.hoisted(() => ({ plausible: true }));
const statsQueryFn = vi.hoisted(() => vi.fn(async () => ({ results: [{ metrics: [3, 7] }] })));
const ranges = vi.hoisted(() => [] as unknown[]);

vi.mock("@/config", async () => ({
  ...(await vi.importActual<object>("@/config")),
  EcencyConfigManager: {
    getConfigValue: (fn: (c: unknown) => unknown) =>
      fn({ visionFeatures: { plausible: { enabled: flags.plausible } } })
  }
}));

vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return {
    ...actual,
    getStatsQueryOptions: (params: {
      url: string;
      metrics: string[];
      enabled?: boolean;
      dateRange?: [string, string];
    }) => {
      ranges.push(params.dateRange);
      return {
        queryKey: ["stats", params.url, params.metrics.join(",")],
        queryFn: statsQueryFn,
        enabled: params.enabled ?? true
      };
    }
  };
});

vi.mock("@/core/hooks", async () => ({
  ...(await vi.importActual<object>("@/core/hooks")),
  useActiveAccount: () => ({ activeUser: { username: "alice" }, username: "alice" })
}));

vi.mock("@/features/shared/entry-stats/entry-page-stats-by-devices", () => ({
  EntryPageStatsByDevices: () => null
}));
vi.mock("@/features/shared/entry-stats/entry-page-stats-by-referrers", () => ({
  EntryPageStatsByReferrers: () => null
}));

import { EntryStats } from "@/features/shared/entry-stats";

describe("EntryStats and the plausible feature flag (#1973)", () => {
  beforeEach(() => {
    statsQueryFn.mockClear();
  });

  it("queries and shows views when plausible is enabled", async () => {
    flags.plausible = true;
    renderWithQueryClient(<EntryStats entry={mockEntry({ author: "bob", permlink: "p" })} />);
    expect(await screen.findByText("7")).toBeInTheDocument();
    expect(statsQueryFn).toHaveBeenCalled();
  });

  it("asks for whole days of UTC, as the post's own date is", () => {
    flags.plausible = true;
    const zone = process.env.TZ;
    vi.useFakeTimers({ now: new Date("2026-01-03T02:30:00Z"), toFake: ["Date"] });
    try {
      // The evening of the day before.
      process.env.TZ = "America/New_York";
      ranges.length = 0;
      renderWithQueryClient(<EntryStats entry={mockEntry({ created: "2026-01-03T02:00:00" })} />);
      expect(ranges[0]).toEqual(["2026-01-03", "2026-01-03"]);
    } finally {
      process.env.TZ = zone;
      vi.useRealTimers();
    }
  });

  it("says nothing about the views when they could not be read", async () => {
    flags.plausible = true;
    statsQueryFn.mockRejectedValue(new Error("400"));
    renderWithQueryClient(<EntryStats entry={mockEntry({ author: "bob", permlink: "p" })} />);
    expect(await screen.findByText("-")).toBeInTheDocument();
    statsQueryFn.mockResolvedValue({ results: [{ metrics: [3, 7] }] });
  });

  it("keeps the numbers it has when reading them again fails", async () => {
    flags.plausible = true;
    const { queryClient } = renderWithQueryClient(
      <EntryStats entry={mockEntry({ author: "bob", permlink: "p" })} />
    );
    fireEvent.click(await screen.findByText("7"));
    await screen.findByText("3s");
    statsQueryFn.mockRejectedValue(new Error("400"));
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ["stats"] });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(queryClient.getQueryCache().findAll({ queryKey: ["stats"] }).map((q) => q.state.status)).toContain("error");
    expect(screen.getAllByText("7")).toHaveLength(2);
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("3s")).toBeInTheDocument();
    statsQueryFn.mockResolvedValue({ results: [{ metrics: [3, 7] }] });
  });

  it("asks nothing and renders nothing when plausible is disabled", async () => {
    flags.plausible = false;
    const { container } = renderWithQueryClient(
      <EntryStats entry={mockEntry({ author: "bob", permlink: "p" })} />
    );
    await new Promise((r) => setTimeout(r, 30));
    expect(statsQueryFn).not.toHaveBeenCalled();
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});
