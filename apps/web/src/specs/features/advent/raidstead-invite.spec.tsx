import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, screen, waitFor } from "@testing-library/react";
import i18next from "i18next";
import { renderWithQueryClient } from "@/specs/test-utils";
import { EcencyConfigManager } from "@/config";
import { RaidsteadInvite } from "@/features/advent/raidstead-invite";

// what the game server really sends: the season running now (or resting) and its own first day
const cal = (season: number, startsAt: string, day = 1, resting = false) => ({
  season,
  day,
  week: Math.min(4, Math.ceil(day / 7)),
  resting,
  startsAt,
  nextDayAt: ""
});
const answer = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

// the options a key was shown with (i18next is mocked to return keys)
const shown = (key: string) => {
  const call = vi.mocked(i18next.t).mock.calls.filter((c) => c[0] === key).at(-1);
  return call?.[1];
};

describe("Raidstead invite on the Advent page", () => {
  const realFetch = globalThis.fetch;
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.useRealTimers();
  });

  it("on the quiet days: the next season's number and start, and a link to /raidstead, for anyone", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 8, 9));
    globalThis.fetch = answer(cal(2, "2026-11-09T00:00:00.000Z", 30, true)) as typeof fetch;
    renderWithQueryClient(<RaidsteadInvite />);
    const link = await screen.findByRole("link", { name: /advent.raidstead-cta/ });
    expect(link).toHaveAttribute("href", "/raidstead");
    expect(shown("advent.raidstead-soon")).toEqual({ n: 3 });
    expect(shown("advent.raidstead-soon-when")).toEqual({
      time: new Date(Date.UTC(2026, 11, 9)).toLocaleString(i18next.language || undefined, { dateStyle: "medium", timeStyle: "short" })
    });
    expect(String(vi.mocked(globalThis.fetch).mock.calls[0][0])).toMatch(/\/v1\/raidstead\/calendar/);
  });

  it("while a season runs: says which one is on", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 9, 9));
    globalThis.fetch = answer(cal(3, "2026-12-09T00:00:00.000Z")) as typeof fetch;
    renderWithQueryClient(<RaidsteadInvite />);
    await screen.findByRole("link", { name: /advent.raidstead-cta/ });
    expect(shown("advent.raidstead-on")).toEqual({ n: 3 });
    expect(screen.queryByText("advent.raidstead-soon")).toBeNull();
  });

  it("a page opened earlier in a season still asks now and then, so it reaches the last raid day", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 5, 12));
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(cal(2, "2026-11-09T00:00:00.000Z", 27))))
      .mockImplementation(async () => new Response(JSON.stringify(cal(2, "2026-11-09T00:00:00.000Z", 29, true))));
    globalThis.fetch = f as typeof fetch;
    renderWithQueryClient(<RaidsteadInvite />);
    await vi.waitFor(() => expect(screen.getByText("advent.raidstead-on")).toBeInTheDocument());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16 * 60_000);
    });
    await vi.waitFor(() => expect(screen.getByText("advent.raidstead-soon")).toBeInTheDocument());
  });

  it("asks again on the last raid day, so an open page turns to 'about to start' when the season rests", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 6, 23, 59, 30));
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(cal(2, "2026-11-09T00:00:00.000Z", 28))))
      .mockImplementation(async () => new Response(JSON.stringify(cal(2, "2026-11-09T00:00:00.000Z", 29, true))));
    globalThis.fetch = f as typeof fetch;
    renderWithQueryClient(<RaidsteadInvite />);
    await vi.waitFor(() => expect(screen.getByText("advent.raidstead-on")).toBeInTheDocument());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000);
    });
    await vi.waitFor(() => expect(screen.getByText("advent.raidstead-soon")).toBeInTheDocument());
  });

  it("asks the calendar again while the season rests, so an open page turns to 'on' when it starts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 8, 23, 59, 30));
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(cal(2, "2026-11-09T00:00:00.000Z", 30, true))))
      .mockImplementation(async () => new Response(JSON.stringify(cal(3, "2026-12-09T00:00:00.000Z"))));
    globalThis.fetch = f as typeof fetch;
    renderWithQueryClient(<RaidsteadInvite />);
    await vi.waitFor(() => expect(screen.getByText("advent.raidstead-soon")).toBeInTheDocument());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000);
    });
    await vi.waitFor(() => expect(screen.getByText("advent.raidstead-on")).toBeInTheDocument());
  });

  it("hides the card when a later refresh fails, rather than showing an old answer", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 8, 9));
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(cal(2, "2026-11-09T00:00:00.000Z", 30, true))))
      .mockImplementation(async () => new Response(JSON.stringify({ error: "x" }), { status: 500 }));
    globalThis.fetch = f as typeof fetch;
    renderWithQueryClient(<RaidsteadInvite />);
    await vi.waitFor(() => expect(screen.getByText("advent.raidstead-soon")).toBeInTheDocument());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000);
    });
    await vi.waitFor(() => expect(screen.queryByRole("link")).toBeNull());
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
