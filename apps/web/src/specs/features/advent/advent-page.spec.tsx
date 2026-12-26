import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithQueryClient, setupModalContainers, cleanupModalContainers } from "@/specs/test-utils";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import type { PublicDoor, SeasonState } from "@/features/advent/types";

const api = vi.hoisted(() => ({
  season: vi.fn(),
  open: vi.fn(),
  answer: vi.fn(),
  wave: vi.fn(),
  result: vi.fn(),
  grand: vi.fn()
}));
// next/font only runs inside the Next build
vi.mock("@/features/advent/font", () => ({ adventFont: {} }));
vi.mock("@/features/advent/client", () => ({ adventApi: api }));
const session = vi.hoisted(() => ({ status: "ready", signNow: vi.fn(), lost: vi.fn() }));
const owner = vi.hoisted(() => ({ account: "maria" as string | null }));
vi.mock("@/features/advent/use-advent-session", () => ({
  useAdventSession: () => session,
  sessionIsFor: (a: string | null | undefined) => !!a && a === owner.account
}));
const postWave = vi.hoisted(() => vi.fn());
vi.mock("@/features/advent/use-advent-wave", () => ({ useAdventWave: () => postWave }));

vi.mock("@/features/advent/raidstead-invite", () => ({ RaidsteadInvite: () => <div data-testid="rs-invite" /> }));

import { AdventCalendar } from "@/app/advent/_components/advent-calendar";

const DAY = 86_400_000;
const START = Date.UTC(2026, 11, 1);
function doors(today: number): PublicDoor[] {
  return Array.from({ length: 24 }, (_, i) => {
    const day = i + 1;
    const unlock = START + i * DAY;
    const status: PublicDoor["status"] = day < today - 1 ? "drawn" : day < today ? "closed" : day === today ? "open" : "locked";
    const kind: PublicDoor["kind"] = day % 2 ? "open" : "poll";
    return {
      day,
      unlockAt: new Date(unlock).toISOString(),
      closeAt: new Date(unlock + DAY - 1).toISOString(),
      kind,
      reward: { kind: "points", amounts: [2500, 1500, 1000] },
      status,
      ...(status === "locked"
        ? {}
        : { prompt: `Prompt for door ${day}`, choices: kind === "poll" ? ["Waves", "Decks", "Scheduled posts"] : [], artwork: null })
    };
  });
}

function signedIn(name: string | null) {
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser: name ? ({ username: name } as never) : null,
    username: name,
    account: null,
    isLoading: false
  } as never);
}

const look = (c: HTMLElement, l: string) => c.querySelectorAll(`[data-look="${l}"]`);

// numbers as an en-US reader sees them, whatever the machine running the specs uses
let numbers: { mockRestore(): void } | undefined;
beforeEach(() => {
  const plain = Number.prototype.toLocaleString;
  numbers = vi.spyOn(Number.prototype, "toLocaleString").mockImplementation(function (this: number, locales?: Intl.LocalesArgument, o?: Intl.NumberFormatOptions) {
    return plain.call(this, locales ?? "en-US", o);
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  setupModalContainers();
  Object.values(api).forEach((f) => f.mockReset());
  api.grand.mockRejectedValue(new Error("no_grand"));
  postWave.mockReset();
  session.status = "ready";
  owner.account = "maria";
});
afterEach(() => {
  numbers?.mockRestore();
  vi.useRealTimers();
  cleanupModalContainers();
  signedIn(null);
});

describe("Advent Calendar page", () => {
  it("shows the teaser before the first door, all presents still wrapped", async () => {
    vi.setSystemTime(Date.UTC(2026, 10, 29, 12));
    signedIn(null);
    api.season.mockResolvedValue({ season: 2026, doors: [] } satisfies SeasonState);
    const { container } = renderWithQueryClient(<AdventCalendar />);
    expect(screen.getByText("advent.teaser-title")).toBeInTheDocument();
    expect(look(container, "locked")).toHaveLength(24);
    expect(screen.getByRole("button", { name: /advent.snow/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /advent.remind/ })).not.toBeInTheDocument();
  });

  it("shows where a signed-in reader stands on 6 December", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9));
    signedIn("maria");
    api.season.mockResolvedValue({
      season: 2026,
      doors: doors(6),
      pool: { left: 21350 },
      me: {
        account: "maria",
        answered: 3,
        reminders: true,
        doors: {
          "1": { opened: true, answered: true, late: false, participation: { amount: 25, status: "paid" } },
          "2": { opened: true, answered: true, late: false, prize: { place: 2, kind: "points", amount: 1500, status: "paid" } },
          "5": { opened: true, answered: true, late: false }
        }
      }
    } satisfies SeasonState);
    const { container } = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(container, "today")).toHaveLength(1));
    expect(look(container, "won")).toHaveLength(1);
    expect(look(container, "answered")).toHaveLength(1);
    expect(look(container, "waiting")).toHaveLength(1);
    expect(look(container, "missed")).toHaveLength(2);
    expect(look(container, "locked")).toHaveLength(18);
    expect(screen.getByText("21,350")).toBeInTheDocument();
    // the Raidstead invite closes the page, for a signed-in reader
    expect(screen.getByTestId("rs-invite")).toBeInTheDocument();
  });

  it("shows the Raidstead invite to a signed-out visitor too", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9));
    signedIn(null);
    api.season.mockResolvedValue({ season: 2026, doors: doors(6) });
    renderWithQueryClient(<AdventCalendar />);
    expect(await screen.findByTestId("rs-invite")).toBeInTheDocument();
  });

  it("shows the grand draw and how far the reader is toward it", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9));
    signedIn("maria");
    api.season.mockResolvedValue({ season: 2026, doors: doors(6), me: { account: "maria", answered: 3, reminders: false, doors: {} } });
    api.grand.mockResolvedValue({ season: 2026, status: "scheduled", drawAt: "2026-12-25T12:00:00.000Z", minDoors: 20, amounts: [5000, 3000, 2000] });
    renderWithQueryClient(<AdventCalendar />);
    await screen.findByText("advent.grand-title");
    expect(screen.getByText("advent.grand-text")).toBeInTheDocument();
    expect(screen.getByText("advent.grand-progress")).toBeInTheDocument();
  });

  it("still shows the doors and the grand draw's winners in January", async () => {
    vi.setSystemTime(Date.UTC(2027, 0, 10, 9));
    signedIn(null);
    api.season.mockResolvedValue({ season: 2026, doors: doors(26) } satisfies SeasonState);
    api.grand.mockResolvedValue({
      season: 2026, status: "drawn", drawAt: "2026-12-25T12:00:00.000Z", minDoors: 20, amounts: [5000, 3000, 2000],
      winners: [{ place: 1, account: "ann" }]
    });
    const { container } = renderWithQueryClient(<AdventCalendar />);
    expect(screen.getByText("advent.season-over")).toBeInTheDocument();
    await waitFor(() => expect(container.querySelectorAll('[data-look]:not([data-look="locked"])')).toHaveLength(24));
    expect(await screen.findByText("@ann")).toBeInTheDocument();
  });

  it("asks a signed-out reader to log in to open today's door", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9));
    signedIn(null);
    session.status = "none";
    api.season.mockResolvedValue({ season: 2026, doors: doors(6) } satisfies SeasonState);
    const { container } = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(container, "today")).toHaveLength(1));
    expect(look(container, "results")).toHaveLength(4);
    expect(screen.getAllByRole("button", { name: "advent.login-to-open" }).length).toBeGreaterThan(0);
  });

  it("tells a signed-out reader to wait for the next season once this one is over", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 26));
    signedIn(null);
    session.status = "none";
    api.season.mockResolvedValue({ season: 2026, doors: doors(26) } satisfies SeasonState);
    renderWithQueryClient(<AdventCalendar />);
    expect(screen.getByText("advent.lede-over")).toBeInTheDocument();
    expect(vi.mocked(i18next.t).mock.calls.some(([k, o]) => k === "advent.lede-over" && (o as { year: number }).year === 2027)).toBe(true);
    expect(screen.getByText("advent.new-to-hive-over")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "advent.login-to-results" })).toBeInTheDocument();
    for (const gone of ["advent.lede", "advent.new-to-hive", "advent.login-to-open"]) expect(screen.queryByText(gone)).not.toBeInTheDocument();
  });

  it("keeps the invitation to play through 25 December", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 25, 23, 59));
    signedIn(null);
    session.status = "none";
    api.season.mockResolvedValue({ season: 2026, doors: doors(26) } satisfies SeasonState);
    renderWithQueryClient(<AdventCalendar />);
    expect(screen.getByText("advent.lede")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "advent.login-to-open" })).toBeInTheDocument();
  });

  it("asks to sign for the results, not to open doors, once the season is over", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 26, 9));
    signedIn("maria");
    session.status = "sign";
    api.season.mockResolvedValue({ season: 2026, doors: doors(26) } satisfies SeasonState);
    renderWithQueryClient(<AdventCalendar />);
    expect(screen.getByRole("button", { name: "advent.sign-for-results" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "advent.sign-once" })).not.toBeInTheDocument();
  });

  async function openMissed(now: number, status: PublicDoor["status"]) {
    vi.setSystemTime(now);
    signedIn("maria");
    const all = doors(26).map((d) => (d.day === 24 ? { ...d, status } : d));
    api.season.mockResolvedValue({ season: 2026, doors: all, pool: { left: 900 }, me: { account: "maria", answered: 0, reminders: false, doors: {} } });
    api.result.mockResolvedValue({ day: 24, seedBlock: 1, seedId: "ab", rule: "r", eligible: [], skipped: [], winners: [{ place: 1, account: "ann" }], entries: 3 });
    api.open.mockResolvedValue({ ...all[23], entry: { answered: false, answer: null, choice: null, late: false, wave: null } });
    const { container } = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(container, "missed")).toHaveLength(24));
    fireEvent.click(look(container, "missed")[23]);
  }

  it("takes a late answer until the season is over, and none after", async () => {
    await openMissed(Date.UTC(2026, 11, 25, 23, 59), "drawn");
    expect(screen.getByText("advent.pool-left")).toBeInTheDocument();
    expect(await screen.findByText(/@ann/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "advent.answer-late" })).toBeInTheDocument();
    cleanup();
    cleanupModalContainers();
    setupModalContainers();
    await openMissed(Date.UTC(2026, 11, 26), "drawn");
    expect(await screen.findByText(/@ann/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "advent.answer-late" })).not.toBeInTheDocument();
    expect(api.open).not.toHaveBeenCalled();
    expect(screen.queryByText("advent.pool-left")).not.toBeInTheDocument();
  });

  it("shows no answer form for a door still waiting for its draw once the season is over", async () => {
    await openMissed(Date.UTC(2026, 11, 26, 9), "closed");
    await waitFor(() => expect(api.result).toHaveBeenCalledWith(2026, 24));
    expect(api.open).not.toHaveBeenCalled();
  });

  it("opens a door still waiting for its draw to a signed-out reader too, without a login, once the season is over", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 26, 9));
    signedIn(null);
    session.status = "none";
    api.season.mockResolvedValue({ season: 2026, doors: doors(26).map((d) => (d.day === 24 ? { ...d, status: "closed" as const } : d)) } satisfies SeasonState);
    api.result.mockRejectedValue(new Error("not_drawn"));
    const { container } = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(container, "closed")).toHaveLength(1));
    fireEvent.click(look(container, "closed")[0]);
    await waitFor(() => expect(api.result).toHaveBeenCalledWith(2026, 24));
  });

  it("keeps the Wave of the reader's own answer reachable once the season is over", async () => {
    vi.setSystemTime(Date.UTC(2027, 0, 10, 9));
    signedIn("maria");
    const all = doors(26);
    api.season.mockResolvedValue({ season: 2026, doors: all, me: { account: "maria", answered: 1, reminders: false, doors: { "3": { opened: true, answered: true, late: false } } } });
    api.result.mockResolvedValue({ day: 3, seedBlock: 1, seedId: "ab", rule: "r", eligible: [], skipped: [], winners: [], entries: 3 });
    api.open.mockResolvedValue({ ...all[2], entry: { answered: true, answer: "hello there", choice: null, late: false, wave: "wave-1" } });
    const { container } = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(container, "answered")).toHaveLength(1));
    fireEvent.click(look(container, "answered")[0]);
    fireEvent.click(await screen.findByRole("button", { name: "advent.your-answer-open" }));
    expect(await screen.findByRole("link", { name: "advent.view-wave" })).toHaveAttribute("href", "/@maria/wave-1");
  });

  it("shows the grand draw's winners after a request that failed once", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 26, 9));
    signedIn(null);
    api.season.mockResolvedValue({ season: 2026, doors: doors(26) } satisfies SeasonState);
    api.grand.mockReset();
    api.grand.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({
      season: 2026, status: "drawn", drawAt: "2026-12-25T12:00:00.000Z", minDoors: 20, amounts: [5000, 3000, 2000],
      winners: [{ place: 1, account: "ann" }]
    });
    renderWithQueryClient(<AdventCalendar />);
    expect(await screen.findByText("@ann", undefined, { timeout: 4000 })).toBeInTheDocument();
  });

  it("asks the server again during the season, and only once after it", async () => {
    vi.useFakeTimers();
    signedIn(null);
    api.season.mockResolvedValue({ season: 2026, doors: doors(26) } satisfies SeasonState);
    api.grand.mockResolvedValue({ season: 2026, status: "drawn", drawAt: "2026-12-25T12:00:00.000Z", minDoors: 20, amounts: [5000], winners: [] });
    vi.setSystemTime(Date.UTC(2026, 11, 25, 9));
    const first = renderWithQueryClient(<AdventCalendar />);
    await act(() => vi.advanceTimersByTimeAsync(11 * 60_000));
    expect(api.season.mock.calls.length).toBeGreaterThan(5);
    expect(api.grand.mock.calls.length).toBeGreaterThan(1);
    first.unmount();
    api.season.mockClear();
    api.grand.mockClear();
    vi.setSystemTime(Date.UTC(2026, 11, 26, 9));
    renderWithQueryClient(<AdventCalendar />);
    await act(() => vi.advanceTimersByTimeAsync(11 * 60_000));
    expect(api.season).toHaveBeenCalledTimes(1);
    expect(api.grand).toHaveBeenCalledTimes(1);
  });

  async function openToday(day: number) {
    vi.setSystemTime(Date.UTC(2026, 11, day, 9));
    signedIn("maria");
    api.season.mockResolvedValue({ season: 2026, doors: doors(day), me: { account: "maria", answered: 0, reminders: false, doors: {} } });
    const d = doors(day)[day - 1];
    api.open.mockResolvedValue({ ...d, entry: { answered: false, answer: null, choice: null, late: false, wave: null } });
    const r = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(r.container, "today")).toHaveLength(1));
    fireEvent.click(look(r.container, "today")[0]);
    await screen.findByText(`Prompt for door ${day}`);
    return r;
  }

  it("submits a written answer, then posts it as a Wave", async () => {
    await openToday(7);
    api.answer.mockResolvedValue({ ok: true, late: false });
    api.wave.mockResolvedValue({ ok: true });
    postWave.mockResolvedValue("wave-xyz");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Curation trails taught me a lot." } });
    fireEvent.click(screen.getByRole("button", { name: "advent.submit-wave" }));
    await screen.findByText("advent.answered-title");
    // after a door is opened and answered, the sheet carries the invite as well
    expect(screen.getAllByTestId("rs-invite").length).toBe(2);
    expect(api.answer).toHaveBeenCalledWith(2026, 7, { answer: "Curation trails taught me a lot." });
    expect(postWave.mock.calls[0][0]).toContain("Curation trails taught me a lot.");
    expect(postWave.mock.calls[0][0]).toContain("#ecencyadvent");
    expect(api.wave).toHaveBeenCalledWith(2026, 7, "wave-xyz");
    expect(api.answer.mock.invocationCallOrder[0]).toBeLessThan(postWave.mock.invocationCallOrder[0]);
  });

  it("keeps the answer when the Wave fails, and offers to post it again", async () => {
    await openToday(7);
    api.answer.mockResolvedValue({ ok: true, late: false });
    postWave.mockRejectedValueOnce(new Error("cancelled"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Curation trails taught me a lot." } });
    fireEvent.click(screen.getByRole("button", { name: "advent.submit-wave" }));
    await screen.findByText("advent.answered-title");
    expect(api.answer).toHaveBeenCalledTimes(1);
    expect(api.wave).not.toHaveBeenCalled();
    postWave.mockResolvedValue("wave-again");
    api.wave.mockResolvedValue({ ok: true });
    fireEvent.click(screen.getByRole("button", { name: "advent.post-wave" }));
    await waitFor(() => expect(api.wave).toHaveBeenCalledWith(2026, 7, "wave-again"));
    expect(api.answer).toHaveBeenCalledTimes(1);
  });

  it("sends a pick and shares a Wave without the choice", async () => {
    await openToday(8);
    api.answer.mockResolvedValue({ ok: true, late: false });
    api.wave.mockResolvedValue({ ok: true });
    postWave.mockResolvedValue("wave-p");
    fireEvent.click(screen.getByRole("radio", { name: "Decks" }));
    fireEvent.click(screen.getByRole("button", { name: "advent.submit" }));
    await screen.findByText("advent.answered-title");
    expect(api.answer).toHaveBeenCalledWith(2026, 8, { choice: 1 });
    expect(postWave.mock.calls[0][0]).not.toContain("Decks");
  });

  it("links the seed block of a drawn door and of the grand draw to hivexplorer.com", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 26, 9));
    signedIn("maria");
    api.season.mockResolvedValue({
      season: 2026,
      doors: doors(6),
      me: { account: "maria", answered: 1, reminders: false, doors: { "2": { opened: true, answered: true, late: false } } }
    });
    api.grand.mockResolvedValue({
      season: 2026, status: "drawn", drawAt: "2026-12-25T12:00:00.000Z", minDoors: 20, amounts: [5000, 3000, 2000],
      seedBlock: 112159700, winners: [{ place: 1, account: "ann" }]
    });
    api.result.mockResolvedValue({ day: 2, seedBlock: 112159614, seedId: "ab", rule: "r", eligible: [], skipped: [], winners: [], entries: 3 });
    const d2 = doors(6)[1];
    api.open.mockResolvedValue({ ...d2, entry: { answered: true, answer: "hello there", choice: null, late: false, wave: null } });
    const { container } = renderWithQueryClient(<AdventCalendar />);
    const grandLink = await screen.findByRole("link", { name: "112,159,700" });
    expect(grandLink).toHaveAttribute("href", "https://hivexplorer.com/block/112159700");
    await waitFor(() => expect(look(container, "answered")).toHaveLength(1));
    fireEvent.click(look(container, "answered")[0]);
    const doorLink = await screen.findByRole("link", { name: "advent.see-block" });
    expect(doorLink).toHaveAttribute("href", "https://hivexplorer.com/block/112159614");
  });

  it("checks a drawn door by fingerprints: no names but the winners', and the reader's own entry", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9));
    signedIn("maria");
    const mine = "b".repeat(64);
    api.season.mockResolvedValue({
      season: 2026,
      doors: doors(6),
      me: { account: "maria", answered: 1, reminders: false, doors: { "2": { opened: true, answered: true, late: false, fingerprint: mine, secret: "5ec2e7" } } }
    });
    api.result.mockResolvedValue({
      day: 2, seedBlock: 112159614, seedId: "ab", rule: "r", entries: 3, eligibleCount: 2,
      commit: { root: "c".repeat(64), count: 3, committedAt: "2026-12-03T00:01:00.000Z", tx: "f00d", postedAt: "2026-12-03T00:01:05.000Z", seedAt: "2026-12-03T02:12:00.000Z" },
      fingerprints: [{ fingerprint: "a".repeat(64), eligible: true }, { fingerprint: mine, eligible: true }, { fingerprint: "d".repeat(64), eligible: false }, { fingerprint: "e".repeat(64), eligible: true }],
      skipped: [{ fingerprint: "a".repeat(64), cause: "group" }],
      winners: [{ place: 1, account: "ann", fingerprint: "e".repeat(64), secret: "77" }]
    });
    const d2 = doors(6)[1];
    api.open.mockResolvedValue({ ...d2, entry: { answered: true, answer: "hello there", choice: null, late: false, wave: null } });
    const { container } = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(container, "answered")).toHaveLength(1));
    fireEvent.click(look(container, "answered")[0]);
    expect(await screen.findByText("advent.qualified")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "advent.see-commit" })).toHaveAttribute("href", "https://hivexplorer.com/tx/f00d");
    const list = screen.getByRole("link", { name: "advent.download-list" }).getAttribute("href")!;
    const text = decodeURIComponent(list.replace(/^data:text\/plain;charset=utf-8,/, ""));
    expect(text).toContain(mine);
    expect(text).toContain("c".repeat(64));
    expect(text).toContain(`skipped ${"a".repeat(64)} group`);
    expect(text).toContain("seed-block 112159614 ab");
    expect(text).toContain("posted 2026-12-03T00:01:05.000Z tx f00d");
    expect(document.body.textContent).toContain("advent.private-note");
    expect(document.body.textContent).not.toContain("advent.private-note-unposted");
    // a winner's account, fingerprint and secret, so anyone can tie the two
    expect(text).toContain(`winner 1 ann ${"e".repeat(64)} 77`);
    // and no account but the winner's
    expect(text.match(/\b[a-z][a-z0-9.-]{2,15}\b/g)!.filter((w) => !["root", "count", "committed", "posted", "tx", "judged", "seed-at", "seed-block", "rule", "winner", "skipped", "group", "eligible", "not-eligible", "f00d", "ab", "ann"].includes(w))).toEqual([]);
    // the reader finds their own entry, with the secret that proves it
    // the sheet is a portal: read the whole page
    expect(document.body.textContent).toContain("advent.your-entry");
    expect(screen.getAllByText(mine).length).toBeGreaterThan(0);
    expect(screen.getByText("5ec2e7")).toBeInTheDocument();
    // a skipped entry is a fingerprint, not a name
    expect(document.body.textContent).not.toMatch(/@undefined/);
    expect(document.body.textContent).toContain("aaaaaaaaaa");
  });

  it("shows a door drawn before commitments, and one whose commitment never reached the chain, without claiming more", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9));
    signedIn("maria");
    api.season.mockResolvedValue({
      season: 2026,
      doors: doors(6),
      me: { account: "maria", answered: 1, reminders: false, doors: { "2": { opened: true, answered: true, late: false } } }
    });
    // the shape of a door drawn before commitments: counts and winners only
    api.result.mockResolvedValue({ day: 2, seedBlock: 9, seedId: "ab", entries: 3, eligibleCount: 2, winners: [{ place: 1, account: "ann" }] });
    const d2 = doors(6)[1];
    api.open.mockResolvedValue({ ...d2, entry: { answered: true, answer: "hello there", choice: null, late: false, wave: null } });
    const { container, unmount } = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(container, "answered")).toHaveLength(1));
    fireEvent.click(look(container, "answered")[0]);
    expect(await screen.findByText("advent.qualified")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("advent.rule");
    expect(document.body.textContent).not.toContain("undefined");
    expect(screen.queryByRole("link", { name: "advent.download-list" })).toBeNull();
    expect(document.body.textContent).not.toContain("advent.private-note");
    unmount();

    // committed, but the post never landed: no claim about the chain, no tx link
    api.result.mockResolvedValue({
      day: 2, seedBlock: 9, seedId: "ab", rule: "r", entries: 3, eligibleCount: 1,
      commit: { root: "c".repeat(64), count: 1, committedAt: "2026-12-03T00:01:00.000Z", tx: null, postedAt: null, judgedAt: null, seedAt: "2026-12-03T08:00:00.000Z" },
      fingerprints: [{ fingerprint: "a".repeat(64), eligible: true }],
      skipped: [],
      winners: [{ place: 1, account: "ann", fingerprint: "a".repeat(64), secret: "77" }]
    });
    const again = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(again.container, "answered")).toHaveLength(1));
    fireEvent.click(look(again.container, "answered")[0]);
    expect(await screen.findByText("advent.private-note-unposted")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "advent.see-commit" })).toBeNull();
    expect(screen.getByRole("link", { name: "advent.download-list" })).toBeInTheDocument();
  });

  it("still shows the reader their fingerprint when it is missing from the published list", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9));
    signedIn("maria");
    api.season.mockResolvedValue({
      season: 2026,
      doors: doors(6),
      me: { account: "maria", answered: 1, reminders: false, doors: { "2": { opened: true, answered: true, late: false, fingerprint: "9".repeat(64), secret: "5ec2e7" } } }
    });
    api.result.mockResolvedValue({
      day: 2, seedBlock: 9, seedId: "ab", rule: "r", entries: 3, eligibleCount: 1,
      commit: { root: "c".repeat(64), count: 1, committedAt: "2026-12-03T00:01:00.000Z", tx: "f00d", postedAt: "2026-12-03T00:01:05.000Z", seedAt: "2026-12-03T02:12:00.000Z" },
      fingerprints: [{ fingerprint: "a".repeat(64), eligible: true }],
      skipped: [],
      winners: []
    });
    const d2 = doors(6)[1];
    api.open.mockResolvedValue({ ...d2, entry: { answered: true, answer: "hello there", choice: null, late: false, wave: null } });
    const { container } = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(container, "answered")).toHaveLength(1));
    fireEvent.click(look(container, "answered")[0]);
    await screen.findByText("advent.qualified");
    expect(document.body.textContent).toContain("advent.your-entry-missing");
    expect(document.body.textContent).toContain("9".repeat(64));
    expect(document.body.textContent).toContain("5ec2e7");
  });

  it("checks a drawn grand draw by fingerprints, with the reader's own entry", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 26, 9));
    signedIn("maria");
    const mine = "b".repeat(64);
    api.season.mockResolvedValue({ season: 2026, doors: doors(6), me: { account: "maria", answered: 20, reminders: false, doors: {}, grandEntry: { fingerprint: mine, secret: "5ec2e7" } } });
    api.grand.mockResolvedValue({
      season: 2026, status: "drawn", drawAt: "2026-12-25T12:00:00.000Z", minDoors: 20, amounts: [5000, 3000, 2000],
      seedBlock: 112159700, seedId: "ab", rule: "r", eligibleCount: 2,
      commit: { root: "c".repeat(64), count: 2, committedAt: "2026-12-25T02:20:00.000Z", tx: "beef", postedAt: "2026-12-25T02:20:05.000Z", seedAt: "2026-12-25T12:00:00.000Z" },
      fingerprints: [{ fingerprint: "e".repeat(64), eligible: true }, { fingerprint: mine, eligible: true }],
      skipped: [],
      winners: [{ place: 1, account: "ann", fingerprint: "e".repeat(64), secret: "77" }]
    });
    renderWithQueryClient(<AdventCalendar />);
    await screen.findByText("advent.grand-title");
    expect(screen.getByText("advent.qualified")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "advent.see-commit" })).toHaveAttribute("href", "https://hivexplorer.com/tx/beef");
    const text = decodeURIComponent(screen.getByRole("link", { name: "advent.download-list" }).getAttribute("href")!.replace(/^data:text\/plain;charset=utf-8,/, ""));
    expect(text).toContain(`winner 1 ann ${"e".repeat(64)} 77`);
    expect(text).toContain(`${mine} eligible`);
    expect(document.body.textContent).toContain("advent.your-entry");
    expect(document.body.textContent).toContain("5ec2e7");
  });

  it("never names a skipped account from an older result, and keeps every winner in the file", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9));
    signedIn("maria");
    api.season.mockResolvedValue({ season: 2026, doors: doors(6), me: { account: "maria", answered: 1, reminders: false, doors: { "2": { opened: true, answered: true, late: false } } } });
    api.result.mockResolvedValue({
      day: 2, seedBlock: 9, seedId: "ab", rule: "r", entries: 3,
      commit: { root: "c".repeat(64), count: 2, committedAt: null, tx: "f00d", postedAt: null, seedAt: null },
      fingerprints: [{ fingerprint: "a".repeat(64), eligible: true }, { fingerprint: "e".repeat(64), eligible: true }],
      skipped: [{ account: "hiddenname", cause: "group" }],
      winners: [{ place: 1, account: "ann" }]
    });
    const d2 = doors(6)[1];
    api.open.mockResolvedValue({ ...d2, entry: { answered: true, answer: "hello there", choice: null, late: false, wave: null } });
    vi.mocked(i18next.t).mockClear();
    const { container } = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(container, "answered")).toHaveLength(1));
    fireEvent.click(look(container, "answered")[0]);
    await screen.findByText("advent.qualified");
    expect(document.body.textContent).not.toContain("hiddenname");
    // the count comes from the eligible fingerprints when the server leaves it out
    expect(vi.mocked(i18next.t).mock.calls.some(([k, o]) => k === "advent.qualified" && (o as { n: string }).n === "2")).toBe(true);
    const text = decodeURIComponent(screen.getByRole("link", { name: "advent.download-list" }).getAttribute("href")!.replace(/^data:text\/plain;charset=utf-8,/, ""));
    expect(text).toContain("winner 1 ann - -");
  });

  it("keeps a failed Wave reachable on a door that has been drawn", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9));
    signedIn("maria");
    api.season.mockResolvedValue({
      season: 2026,
      doors: doors(6),
      me: { account: "maria", answered: 1, reminders: false, doors: { "2": { opened: true, answered: true, late: false } } }
    });
    api.result.mockResolvedValue({ day: 2, seedBlock: 1, seedId: "ab", rule: "r", eligible: [], skipped: [], winners: [], entries: 3 });
    const d2 = doors(6)[1];
    api.open.mockResolvedValue({ ...d2, entry: { answered: true, answer: "hello there", choice: null, late: false, wave: null } });
    const { container } = renderWithQueryClient(<AdventCalendar />);
    await waitFor(() => expect(look(container, "answered")).toHaveLength(1));
    fireEvent.click(look(container, "answered")[0]);
    fireEvent.click(await screen.findByRole("button", { name: "advent.your-answer-open" }));
    expect(await screen.findByRole("button", { name: "advent.post-wave" })).toBeInTheDocument();
  });

  it("offers to try again when the calendar does not load", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9));
    signedIn(null);
    session.status = "none";
    api.season.mockRejectedValue(new Error("offline"));
    renderWithQueryClient(<AdventCalendar />);
    expect(await screen.findByText("advent.calendar-failed", {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it("keeps a published Wave that could not be linked, and links that one when the door is opened again", async () => {
    localStorage.clear();
    const { container } = await openToday(7);
    api.answer.mockResolvedValue({ ok: true, late: false });
    api.wave.mockRejectedValue(new Error("offline"));
    postWave.mockResolvedValue("wave-once");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Curation trails taught me a lot." } });
    fireEvent.click(screen.getByRole("button", { name: "advent.submit-wave" }));
    await screen.findByText("advent.answered-title", {}, { timeout: 8000 });
    expect(postWave).toHaveBeenCalledTimes(1);
    // close and open the door again: the server has no Wave for it yet
    fireEvent.click(screen.getByRole("button", { name: "advent.back" }));
    await waitFor(() => expect(screen.queryByText("advent.answered-title")).not.toBeInTheDocument());
    api.open.mockResolvedValue({ ...doors(7)[6], entry: { answered: true, answer: "Curation trails taught me a lot.", choice: null, late: false, wave: null } });
    api.wave.mockReset();
    api.wave.mockResolvedValue({ ok: true });
    fireEvent.click(look(container, "today")[0] ?? container.querySelector('[data-look="waiting"]')!);
    fireEvent.click(await screen.findByRole("button", { name: "advent.link-wave" }, { timeout: 3000 }));
    await waitFor(() => expect(api.wave).toHaveBeenCalledWith(2026, 7, "wave-once"));
    expect(postWave).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "advent.post-wave" })).not.toBeInTheDocument();
  }, 20_000);

  it("never links a Wave once the shared session belongs to another account", async () => {
    localStorage.clear();
    await openToday(7);
    api.answer.mockResolvedValue({ ok: true, late: false });
    api.wave.mockResolvedValue({ ok: true });
    // another tab signs in as bob while maria's Wave is being posted
    postWave.mockImplementation(async () => {
      owner.account = "bob";
      return "wave-maria";
    });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Curation trails taught me a lot." } });
    fireEvent.click(screen.getByRole("button", { name: "advent.submit-wave" }));
    await screen.findByText("advent.answered-title");
    expect(api.wave).not.toHaveBeenCalled();
    // kept for maria, to link once her session is back
    expect(localStorage.getItem("ecency_advent_wave_pending_2026_maria_7")).toContain("wave-maria");
  });
});
