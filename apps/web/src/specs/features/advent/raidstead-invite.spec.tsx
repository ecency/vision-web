import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { screen, waitFor } from "@testing-library/react";
import { renderWithQueryClient } from "@/specs/test-utils";
import { EcencyConfigManager } from "@/config";
import { RaidsteadInvite } from "@/features/advent/raidstead-invite";

const cal = (season: number, startsAt: string) => ({
  season,
  day: 1,
  week: 1,
  resting: false,
  startsAt,
  nextDayAt: ""
});
const answer = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe("Raidstead invite on the Advent page", () => {
  const realFetch = globalThis.fetch;
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.useRealTimers();
  });

  it("before season 3: the start time and a link to /raidstead, for anyone", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9));
    globalThis.fetch = answer(cal(3, "2026-12-09T00:00:00.000Z")) as typeof fetch;
    renderWithQueryClient(<RaidsteadInvite />);
    const link = await screen.findByRole("link", { name: /advent.raidstead-cta/ });
    expect(link).toHaveAttribute("href", "/raidstead");
    expect(screen.getByText("advent.raidstead-soon")).toBeInTheDocument();
    expect(screen.getByText("advent.raidstead-soon-when")).toBeInTheDocument();
    expect(String(vi.mocked(globalThis.fetch).mock.calls[0][0])).toMatch(/\/v1\/raidstead\/calendar/);
  });

  it("once season 3 is running: says it is on", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 9, 9));
    globalThis.fetch = answer(cal(3, "2026-12-09T00:00:00.000Z")) as typeof fetch;
    renderWithQueryClient(<RaidsteadInvite />);
    expect(await screen.findByText("advent.raidstead-on")).toBeInTheDocument();
    expect(screen.queryByText("advent.raidstead-soon")).toBeNull();
  });

  it("shows nothing when the calendar cannot be read", async () => {
    globalThis.fetch = answer({ error: "x" }, 500) as typeof fetch;
    renderWithQueryClient(<RaidsteadInvite />);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("asks nothing and shows nothing where Raidstead is turned off", async () => {
    const flag = EcencyConfigManager.CONFIG.visionFeatures.raidstead;
    const was = flag.enabled;
    (flag as { enabled: boolean }).enabled = false;
    try {
      const f = answer(cal(3, "2026-12-09T00:00:00.000Z"));
      globalThis.fetch = f as typeof fetch;
      renderWithQueryClient(<RaidsteadInvite />);
      await new Promise((r) => setTimeout(r, 20));
      expect(f).not.toHaveBeenCalled();
      expect(screen.queryByRole("link")).toBeNull();
    } finally {
      (flag as { enabled: boolean }).enabled = was;
    }
  });
});
