import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The page around the scene: the scene itself (WebGL) is stubbed, the games
// API is mocked, and the Ecency user is switched under the page.
const { scene, api, box, nav } = vi.hoisted(() => ({
  scene: {
    setSlot: vi.fn(),
    sync: vi.fn(),
    attack: vi.fn(() => ({ resolve: vi.fn() })),
    cheer: vi.fn(),
    destroy: vi.fn(),
    renderer: "2d"
  },
  api: {
    state: vi.fn(),
    signOut: vi.fn(async () => ({ ok: true })),
    rally: vi.fn(),
    chest: vi.fn(),
    attack: vi.fn(),
    scout: vi.fn(),
    quests: vi.fn(),
    build: vi.fn(),
    talk: vi.fn(),
    powers: vi.fn(),
    join: vi.fn(),
    communities: vi.fn(async () => ({ communities: [] })),
    leaderboard: vi.fn(async () => ({ season: 1, alliances: [] })),
    calendar: vi.fn(),
    session: vi.fn(),
    // an older server has no help routes
    help: vi.fn(async (): Promise<unknown> => {
      throw Object.assign(new Error("Not Found"), { status: 404, code: "not_found" });
    }),
    helpAttack: vi.fn(),
    // the festival and Season Wrapped: a server without them by default (set in beforeEach)
    festival: vi.fn(),
    festivalAttack: vi.fn(),
    wrapped: vi.fn()
  },
  nav: { push: vi.fn(), writer: vi.fn(), card: vi.fn(async (): Promise<string | null> => null), week: vi.fn() },
  box: {
    stored: null as { account: string; token: string; expiresAt: string; ecency?: boolean } | null
  }
}));
vi.mock("@ecency/raidstead", async (orig) => ({
  ...(await orig<typeof import("@ecency/raidstead")>()),
  createScene: vi.fn(() => scene)
}));
vi.mock("@/features/raidstead/client", () => ({
  raidsteadApi: api,
  loadSession: () => box.stored,
  saveSession: (s: typeof box.stored) => {
    box.stored = s;
  },
  clearSession: vi.fn(() => {
    box.stored = null;
  }),
  signIn: vi.fn(),
  signerFor: vi.fn(() => "extension"),
  signOut: vi.fn(async () => {
    box.stored = null;
  })
}));
vi.mock("@/api/queries", () => ({ useHydrated: () => true }));
vi.mock("@/features/shared/login", () => ({ LoginDialog: () => null }));
vi.mock("@/app/publish/_hooks", () => ({ usePublishHandoffWriter: () => nav.writer }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push }) }));
// the share card is drawn and uploaded on its own (a canvas and the image server)
vi.mock("@/features/raidstead/share-card", () => ({ shareCardImage: nav.card }));
// last week's kills: a server without the route by default
vi.mock("@/features/raidstead/week", () => ({ useWeekWinners: nav.week }));

import i18next from "i18next";
import enUS from "@/features/i18n/locales/en-US.json";
import { createScene } from "@ecency/raidstead";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { clearSession, signerFor, signIn } from "@/features/raidstead/client";
import { RaidsteadGame } from "@/app/raidstead/_components/raidstead-game";
import { LeaderboardSheet } from "@/app/raidstead/_components/sheets";
import { refillTime } from "@/features/raidstead/game";

const expiry = () => new Date(Date.now() + 86_400_000).toISOString();

// Waits for the page by turns of the event loop, not by the clock (#2053). After
// mount the page renders in steps React schedules as tasks (the calendar's answer,
// then the sign-in effect), and findBy gives them 1s of wall time: a worker that
// stalls for a second under full-suite load meets that deadline before the next
// render. Every answer here is mocked, so the page is done after a few task turns
// however slow the machine is.
async function settled<T>(find: () => T, turns = 20): Promise<T> {
  for (let turn = 0; ; turn++) {
    await act(() => new Promise<void>((done) => setTimeout(done, 0)));
    try {
      return find();
    } catch (e) {
      if (turn >= turns) throw e;
    }
  }
}

// What a visible line says: the values the page last gave that string (the i18n
// stand-in shows the key alone, so "5 / 15" reads "raidstead.energy.value").
const shown = (key: string) =>
  vi
    .mocked(i18next.t)
    .mock.calls.filter(([k]) => k === key)
    .at(-1)?.[1];

// the tab in the background (true) or showing (false); undo() gives jsdom's own answer back
const tabHidden = (hidden: boolean) =>
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
const undoTabHidden = () => delete (document as unknown as { hidden?: boolean }).hidden;

// the Ecency login: this tab's store copy and the one every tab shares
// A wallet extension in the browser, as the page looks for one: Keychain's
// global. Only its presence matters here.
const walletInBrowser = (there: boolean) => {
  const w = window as Window & { hive_keychain?: Record<string, never> };
  if (there) w.hive_keychain = {};
  else delete w.hive_keychain;
};

const asUser = (username: string | null) => {
  if (username) localStorage.setItem("ecency_active_user", JSON.stringify(username));
  else localStorage.removeItem("ecency_active_user");
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser: username ? { username } : null,
    username
  } as any);
};

function state() {
  return {
    calendar: {
      season: 1,
      day: 3,
      week: 1,
      resting: false,
      startsAt: "2026-10-05T00:00:00.000Z",
      nextDayAt: ""
    },
    account: { name: "ann", karma: 0, shards: 0, kills: 0, scouts: 0, badges: [] },
    trophies: [],
    alliance: {
      community: "hive-123456",
      title: "Ink & Oak",
      week: 1,
      boss: {
        kind: "beetle",
        hp: 600,
        maxHp: 600,
        alive: true,
        phase: 1,
        gnats: 0,
        waspHp: 0,
        weakness: null,
        echo: null,
        reshuffleAt: null
      },
      town: { tower: 0, workshop: 0, trophy: 0, hall: 0, library: 0, beacon: 0, walls: 0 },
      mats: 60,
      web: null,
      webTalk: [],
      chest: 0,
      chestGoal: 1000,
      buffToday: false,
      kills: 0,
      raiders: [],
      notes: []
    },
    member: {
      energy: 5,
      maxEnergy: 15,
      scoutsLeft: 1,
      rallied: false,
      quests: [],
      powers: [],
      equipped: [],
      slots: 0,
      attackDays: 0
    }
  };
}

describe("Raidstead page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("ecency_raidstead_seen_week", JSON.stringify("1-1")); // no week card
    localStorage.setItem("ecency_raidstead_first_day", JSON.stringify({ ann: 99, bob: 99 })); // no first-day guide
    box.stored = {
      account: "ann",
      token: "rs1_ann",
      expiresAt: new Date(Date.now() + 86_400_000).toISOString()
    };
    api.state.mockResolvedValue(state());
    nav.card.mockResolvedValue(null);
    nav.week.mockReturnValue(null);
    // a full reset: one-time answers a failed test left unused must not reach the next one
    api.calendar.mockReset().mockResolvedValue(state().calendar);
    const notFound = () => Object.assign(new Error("Not Found"), { status: 404, code: "not_found", message: "Not Found" });
    api.festival.mockReset().mockRejectedValue(notFound());
    api.festivalAttack.mockReset();
    api.wrapped.mockReset().mockRejectedValue(notFound());
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("ends the game session when the Ecency user logs out", async () => {
    asUser("ann");
    const view = render(<RaidsteadGame />);
    await waitFor(() => expect(api.state).toHaveBeenCalled());
    await screen.findByText("raidstead.alliance.label");
    asUser(null);
    view.rerender(<RaidsteadGame />);
    await waitFor(() => expect(clearSession).toHaveBeenCalled());
    expect(api.signOut).toHaveBeenCalled();
    expect(box.stored).toBeNull();
  });

  it("ends a game session made for an Ecency login that logged out on another page", async () => {
    box.stored = { ...box.stored!, ecency: true };
    asUser(null);
    render(<RaidsteadGame />);
    await waitFor(() => expect(clearSession).toHaveBeenCalled());
    expect(api.signOut).toHaveBeenCalled();
    expect(api.state).not.toHaveBeenCalled();
  });

  it("signs in by itself for an Ecency login ecency.com can vouch for", async () => {
    box.stored = null;
    asUser("ann");
    vi.mocked(signerFor).mockReturnValue("ecency");
    vi.mocked(signIn).mockResolvedValueOnce({ account: "ann", token: "rs1_ann", expiresAt: expiry(), ecency: true });
    try {
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      // by itself: ecency.com only, no wallet
      expect(vi.mocked(signIn).mock.calls).toEqual([["ann", "ecency", true]]);
      expect(box.stored).toMatchObject({ account: "ann", token: "rs1_ann" });
    } finally {
      vi.mocked(signerFor).mockReturnValue("extension");
      vi.mocked(signIn).mockReset();
    }
  });

  it("offers the sign-in button when ecency.com could not vouch; only the player's tap may ask a wallet", async () => {
    box.stored = null;
    asUser("ann");
    vi.mocked(signerFor).mockReturnValue("ecency");
    // ecency.com's route is down: its failure, as the client reports it
    vi.mocked(signIn).mockRejectedValueOnce(Object.assign(new Error("session: 502"), { status: 502, code: "", vouching: true }));
    try {
      render(<RaidsteadGame />);
      const button = await screen.findByRole("button", { name: /raidstead.signin.play-as/ });
      expect(vi.mocked(signIn).mock.calls).toEqual([["ann", "ecency", true]]);
      // the sheet says that it did not work: no toast is drawn behind it
      expect(screen.getByRole("alert").textContent).toBe("raidstead.signin.failed");
      // no wallet in this browser: none will ask
      expect(screen.queryByText("raidstead.signin.extension-note")).toBeNull();
      // a tap that fails too keeps saying so
      vi.mocked(signIn).mockRejectedValueOnce(new Error("session: 502"));
      fireEvent.click(button);
      await waitFor(() => expect(signIn).toHaveBeenCalledTimes(2));
      expect(screen.getByRole("alert").textContent).toBe("raidstead.signin.failed");
      vi.mocked(signIn).mockResolvedValueOnce({ account: "ann", token: "rs1_ann", expiresAt: expiry(), ecency: true });
      fireEvent.click(screen.getByRole("button", { name: /raidstead.signin.play-as/ }));
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(vi.mocked(signIn).mock.calls[2]).toEqual(["ann", "ecency", true, true]);
    } finally {
      vi.mocked(signerFor).mockReturnValue("extension");
      vi.mocked(signIn).mockReset();
    }
  });

  it("says a wallet will ask once the page's own try has failed and there is one", async () => {
    box.stored = null;
    asUser("ann");
    walletInBrowser(true);
    vi.mocked(signerFor).mockReturnValue("ecency");
    vi.mocked(signIn).mockRejectedValueOnce(new Error("session: 502"));
    try {
      render(<RaidsteadGame />);
      await screen.findByRole("alert");
      expect(screen.getByText("raidstead.signin.extension-note")).toBeTruthy();
    } finally {
      walletInBrowser(false);
      vi.mocked(signerFor).mockReturnValue("extension");
      vi.mocked(signIn).mockReset();
    }
  });

  it("does not call it a failure when ecency.com is not set up to vouch", async () => {
    box.stored = null;
    asUser("ann");
    vi.mocked(signerFor).mockReturnValueOnce("ecency").mockReturnValue(null);
    vi.mocked(signIn).mockRejectedValueOnce(Object.assign(new Error("session: 404"), { status: 404, code: "not_configured" }));
    try {
      render(<RaidsteadGame />);
      // what the sheet offered before there was such a route
      await screen.findByText("raidstead.signin.need-extension");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("button", { name: /raidstead.signin.play-as/ })).toBeNull();
    } finally {
      vi.mocked(signerFor).mockReturnValue("extension");
      vi.mocked(signIn).mockReset();
    }
  });

  it("says a login that ecency.com no longer takes needs renewing, not that trying again helps", async () => {
    box.stored = null;
    asUser("ann");
    vi.mocked(signerFor).mockReturnValue("ecency");
    vi.mocked(signIn).mockRejectedValueOnce(Object.assign(new Error("session: 401"), { status: 401, code: "unauthorized", vouching: true }));
    try {
      render(<RaidsteadGame />);
      expect((await screen.findByRole("alert")).textContent).toBe("raidstead.signin.expired");
    } finally {
      vi.mocked(signerFor).mockReturnValue("extension");
      vi.mocked(signIn).mockReset();
    }
  });

  it.each([
    ["the games API refuses a signed proof", { status: 401, code: "bad_proof" }, false],
    ["ecency.com refuses but a wallet can sign instead", { status: 401, code: "unauthorized", vouching: true }, true]
  ])("does not tell the player to renew the Ecency login when %s", async (_what, error, wallet) => {
    box.stored = null;
    asUser("ann");
    if (wallet) walletInBrowser(true);
    vi.mocked(signerFor).mockReturnValue(wallet ? "ecency" : "key");
    vi.mocked(signIn).mockRejectedValueOnce(Object.assign(new Error("refused"), error));
    try {
      render(<RaidsteadGame />);
      expect((await screen.findByRole("alert")).textContent).toBe("raidstead.signin.failed");
    } finally {
      walletInBrowser(false);
      vi.mocked(signerFor).mockReturnValue("extension");
      vi.mocked(signIn).mockReset();
    }
  });

  it("does not tell one user what a try for another said", async () => {
    box.stored = null;
    asUser("ann");
    vi.mocked(signerFor).mockReturnValue("ecency");
    vi.mocked(signIn).mockRejectedValueOnce(new Error("session: 502"));
    try {
      const view = render(<RaidsteadGame />);
      await screen.findByRole("alert");
      // ann logs out of Ecency: the guest has tried nothing
      vi.mocked(signerFor).mockReturnValue(null);
      asUser(null);
      view.rerender(<RaidsteadGame />);
      await screen.findByText("raidstead.signin.need-extension");
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      vi.mocked(signerFor).mockReturnValue("extension");
      vi.mocked(signIn).mockReset();
    }
  });

  it("says the game could not be loaded when the tap signed in but the game does not answer", async () => {
    box.stored = null;
    asUser("ann");
    vi.mocked(signIn).mockResolvedValueOnce({ account: "ann", token: "rs1_ann", expiresAt: expiry(), ecency: true });
    api.state.mockRejectedValueOnce({ status: 500, code: "internal", message: "x" });
    try {
      render(<RaidsteadGame />);
      fireEvent.click(await settled(() => screen.getByRole("button", { name: /raidstead.signin.play-as/ })));
      await settled(() => screen.getByText("raidstead.errors.load-failed"));
      // the session is kept: "try again" loads the game with it
      expect(box.stored).toMatchObject({ token: "rs1_ann" });
      fireEvent.click(screen.getByRole("button", { name: "g.try-again" }));
      await settled(() => screen.getByRole("button", { name: /raidstead.actions.rally/ }));
      expect(signIn).toHaveBeenCalledTimes(1);
    } finally {
      vi.mocked(signIn).mockReset();
    }
  });

  it("says on the sheet that the player's tap did not work; not again after one that did", async () => {
    box.stored = null;
    asUser("ann");
    vi.mocked(signIn).mockRejectedValueOnce(new Error("not signed"));
    try {
      render(<RaidsteadGame />);
      const button = await screen.findByRole("button", { name: /raidstead.signin.play-as/ });
      expect(screen.queryByRole("alert")).toBeNull();
      fireEvent.click(button);
      expect((await screen.findByRole("alert")).textContent).toBe("raidstead.signin.failed");
      vi.mocked(signIn).mockResolvedValueOnce({ account: "ann", token: "rs1_ann", expiresAt: expiry(), ecency: true });
      fireEvent.click(screen.getByRole("button", { name: /raidstead.signin.play-as/ }));
      fireEvent.click(await screen.findByRole("button", { name: /raidstead.actions.menu/ }));
      fireEvent.click(await screen.findByRole("button", { name: "raidstead.signin.sign-out" }));
      // back on the sign-in sheet: the old failure is not told again
      await screen.findByRole("button", { name: /raidstead.signin.play-as/ });
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      vi.mocked(signIn).mockReset();
    }
  });

  it("sends a typed name to the wallet, whatever this browser holds for that account", async () => {
    box.stored = null;
    asUser(null);
    walletInBrowser(true);
    // the account was logged in to Ecency here once: its token is still stored
    vi.mocked(signerFor).mockReturnValue("ecency");
    vi.mocked(signIn).mockResolvedValueOnce({ account: "alice", token: "rs1_alice", expiresAt: expiry(), ecency: false });
    try {
      render(<RaidsteadGame />);
      fireEvent.change(await screen.findByLabelText("raidstead.signin.username"), { target: { value: "alice" } });
      fireEvent.click(screen.getByRole("button", { name: "raidstead.signin.with-wallet" }));
      await waitFor(() => expect(signIn).toHaveBeenCalled());
      expect(vi.mocked(signIn).mock.calls).toEqual([["alice", "extension", false, true]]);
    } finally {
      walletInBrowser(false);
      vi.mocked(signerFor).mockReturnValue("extension");
      vi.mocked(signIn).mockReset();
    }
  });

  it.each([
    ["User cancelled", "User cancelled"],
    ["<b>no</b> posting key", "<b>no</b> posting key"]
  ])("says the wallet's own reason when it refuses: %s", async (message, text) => {
    box.stored = null;
    asUser(null);
    walletInBrowser(true);
    vi.mocked(signIn).mockRejectedValueOnce(Object.assign(new Error(message), { walletMessage: message }));
    // the stand-in shows keys only; this line needs its words to check the reason is text
    const real = vi.mocked(i18next.t).getMockImplementation();
    vi.mocked(i18next.t).mockImplementation(((key: string, values?: { reason?: string }) =>
      key === "raidstead.signin.refused" ? `Signing in did not work: ${values?.reason}` : key) as never);
    try {
      render(<RaidsteadGame />);
      fireEvent.change(await screen.findByLabelText("raidstead.signin.username"), { target: { value: "alice" } });
      fireEvent.click(screen.getByRole("button", { name: "raidstead.signin.with-wallet" }));
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe(`Signing in did not work: ${text}`);
      expect(alert.querySelector("b")).toBeNull();
    } finally {
      if (real) vi.mocked(i18next.t).mockImplementation(real);
      walletInBrowser(false);
      vi.mocked(signIn).mockReset();
    }
  });

  it("has the refusal line in the locale, with the wallet's reason in it", () => {
    // the refusal case above stands in its own words for the line; this is the real one
    expect(enUS.raidstead.signin.refused).toMatch(/\{\{reason\}\}/);
  });

  it("keeps the general line when the wallet gives no reason", async () => {
    box.stored = null;
    asUser(null);
    walletInBrowser(true);
    vi.mocked(signIn).mockRejectedValueOnce(Object.assign(new Error("not signed"), { walletMessage: undefined }));
    try {
      render(<RaidsteadGame />);
      fireEvent.change(await screen.findByLabelText("raidstead.signin.username"), { target: { value: "alice" } });
      fireEvent.click(screen.getByRole("button", { name: "raidstead.signin.with-wallet" }));
      expect((await screen.findByRole("alert")).textContent).toBe("raidstead.signin.failed");
    } finally {
      walletInBrowser(false);
      vi.mocked(signIn).mockReset();
    }
  });

  it("does not sign in by itself with a wallet: the player taps first", async () => {
    box.stored = null;
    asUser("ann");
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.signin.play-as/ });
    expect(signIn).not.toHaveBeenCalled();
    expect(screen.getByText("raidstead.signin.extension-note")).toBeTruthy();
  });

  it("drops a wallet answer that comes back after the Ecency user switched", async () => {
    box.stored = null;
    asUser("ann");
    let finish!: (s: unknown) => void;
    vi.mocked(signIn).mockReturnValueOnce(new Promise((r) => (finish = r)) as any);
    const view = render(<RaidsteadGame />);
    fireEvent.click(await screen.findByRole("button", { name: /raidstead.signin.play-as/ }));
    asUser("bob");
    view.rerender(<RaidsteadGame />);
    await act(async () => {
      finish({ account: "ann", token: "rs1_ann", expiresAt: expiry(), ecency: true });
    });
    expect(box.stored).toBeNull();
    expect(api.state).not.toHaveBeenCalled();
  });

  it("ignores a state answer that belongs to an earlier game session", async () => {
    asUser("ann");
    let late!: (s: unknown) => void;
    api.state.mockReturnValueOnce(new Promise((r) => (late = r)));
    render(<RaidsteadGame />);
    await waitFor(() => expect(api.state).toHaveBeenCalledTimes(1));
    box.stored = { account: "bob", token: "rs1_bob", expiresAt: expiry() };
    await act(async () => {
      late(state());
    });
    expect(screen.queryByRole("button", { name: /raidstead.actions.rally/ })).toBeNull();
  });

  it("offers a retry when the game server cannot be reached", async () => {
    asUser("ann");
    api.state.mockRejectedValueOnce({ status: 0, code: "offline", message: "x" });
    render(<RaidsteadGame />);
    fireEvent.click(await screen.findByRole("button", { name: "g.try-again" }));
    await screen.findByText("raidstead.alliance.label");
  });

  it("retries a spend with the same key after a reload", async () => {
    asUser("ann");
    const first = render(<RaidsteadGame />);
    api.rally.mockRejectedValueOnce({ status: 0, code: "offline", message: "x" });
    const rally = await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    await act(async () => {
      fireEvent.click(rally);
    });
    await waitFor(() => expect(api.rally).toHaveBeenCalledTimes(1));
    first.unmount();
    render(<RaidsteadGame />);
    api.rally.mockResolvedValueOnce({ applied: { energy: 10 }, balance: 400 });
    const again = await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    await act(async () => {
      fireEvent.click(again);
    });
    await waitFor(() => expect(api.rally).toHaveBeenCalledTimes(2));
    expect(api.rally.mock.calls[1][0]).toBe(api.rally.mock.calls[0][0]);
  });

  it("asks for the new game day again when the first ask after midnight fails", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // a background tab: only the asks for the new day go out, not the regular ones
    tabHidden(true);
    try {
      asUser("ann");
      const past = {
        ...state(),
        calendar: { ...state().calendar, nextDayAt: new Date(Date.now() - 1000).toISOString() }
      };
      api.state.mockResolvedValue(past);
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      const before = api.state.mock.calls.length;
      api.state.mockRejectedValueOnce({ status: 0, code: "offline", message: "x" });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(31_000);
      });
      expect(api.state.mock.calls.length).toBe(before + 1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(31_000);
      });
      expect(api.state.mock.calls.length).toBe(before + 2);
    } finally {
      undoTabHidden();
      vi.useRealTimers();
    }
  });

  it("ends the game session when Ecency logs out in another tab", async () => {
    asUser("ann");
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    localStorage.removeItem("ecency_active_user");
    await act(async () => {
      dispatchEvent(new StorageEvent("storage", { key: "ecency_active_user" }));
    });
    expect(clearSession).toHaveBeenCalled();
    expect(api.signOut).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /raidstead.actions.rally/ })).toBeNull();
  });

  it("does not sign in again in a loop when every new session is refused", async () => {
    asUser("ann");
    vi.mocked(signerFor).mockReturnValue("key");
    let n = 0;
    vi.mocked(signIn).mockImplementation(async () => ({
      account: "ann",
      token: `rs1_ann_${++n}`,
      expiresAt: expiry(),
      ecency: true
    }));
    api.state.mockRejectedValue({ status: 401, code: "unauthorized", message: "x" });
    try {
      render(<RaidsteadGame />);
      await waitFor(() => expect(signIn).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 300));
      expect(vi.mocked(signIn).mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      vi.mocked(signerFor).mockReturnValue("extension");
      vi.mocked(signIn).mockReset();
    }
  });

  it("keeps a spend's key when a gateway answered instead of games-api", async () => {
    asUser("ann");
    render(<RaidsteadGame />);
    const rally = await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    api.rally.mockRejectedValueOnce({ status: 504, code: "error", message: "x" });
    await act(async () => {
      fireEvent.click(rally);
    });
    await waitFor(() => expect(api.rally).toHaveBeenCalledTimes(1));
    api.rally.mockResolvedValueOnce({ applied: { energy: 10 }, balance: 400 });
    await waitFor(() => expect((rally as HTMLButtonElement).disabled).toBe(false));
    await act(async () => {
      fireEvent.click(rally);
    });
    await waitFor(() => expect(api.rally).toHaveBeenCalledTimes(2));
    expect(api.rally.mock.calls[1][0]).toBe(api.rally.mock.calls[0][0]);
  });

  it("does not sign in again as a user who logged out in another tab while loading", async () => {
    asUser("ann");
    box.stored = { ...box.stored!, ecency: true };
    vi.mocked(signerFor).mockReturnValue("key");
    vi.mocked(signIn).mockImplementation(async () => ({
      account: "ann",
      token: "rs1_ann_new",
      expiresAt: expiry(),
      ecency: true
    }));
    let late!: (s: unknown) => void;
    api.state.mockReturnValueOnce(new Promise((r) => (late = r)));
    try {
      render(<RaidsteadGame />);
      await waitFor(() => expect(api.state).toHaveBeenCalledTimes(1));
      localStorage.removeItem("ecency_active_user");
      await act(async () => {
        dispatchEvent(new StorageEvent("storage", { key: "ecency_active_user" }));
      });
      await act(async () => {
        late(state());
      });
      await waitFor(() => expect(signIn).toHaveBeenCalled());
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });
      expect(box.stored).toBeNull();
      expect(screen.queryByRole("button", { name: /raidstead.actions.rally/ })).toBeNull();
    } finally {
      vi.mocked(signerFor).mockReturnValue("extension");
      vi.mocked(signIn).mockReset();
    }
  });

  it("reloads for the new game session when another tab signs in as someone else", async () => {
    asUser(null);
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    const calls = api.state.mock.calls.length;
    let late!: (s: unknown) => void;
    api.state.mockReturnValueOnce(new Promise((r) => (late = r)));
    box.stored = { account: "bob", token: "rs1_bob", expiresAt: expiry() };
    await act(async () => {
      dispatchEvent(new StorageEvent("storage", { key: "ecency_raidstead_session_v2" }));
    });
    // ann's state is gone at once, before bob's arrives
    expect(screen.queryByRole("button", { name: /raidstead.actions.rally/ })).toBeNull();
    expect(api.state.mock.calls.length).toBe(calls + 1);
    await act(async () => {
      late(state());
    });
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
  });

  it("keeps playing when another tab rewrites the same game session", async () => {
    asUser(null);
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    const calls = api.state.mock.calls.length;
    box.stored = { ...box.stored!, expiresAt: new Date(Date.now() + 2 * 86_400_000).toISOString() };
    await act(async () => {
      dispatchEvent(new StorageEvent("storage", { key: "ecency_raidstead_session_v2" }));
    });
    expect(screen.getByRole("button", { name: /raidstead.actions.rally/ })).toBeTruthy();
    expect(api.state.mock.calls.length).toBe(calls);
  });

  it("tells who a tapped hero is, and attacks with their type from the card", async () => {
    asUser("ann");
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    const onTap = vi.mocked(createScene).mock.calls.at(-1)![1]!.onTap!;
    api.attack.mockResolvedValueOnce({ damage: 10, weak: false, killed: false });
    await act(async () => {
      onTap({ kind: "hero", hero: "smith" });
    });
    expect(screen.getByText("raidstead.hero-card.smith")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "raidstead.hero-card.attack" }));
    });
    await waitFor(() => expect(api.attack).toHaveBeenCalledWith("forge", 0));
    expect(screen.queryByText("raidstead.hero-card.smith")).toBeNull();
  });

  it("opens a hero's card from a button, without the canvas", async () => {
    asUser("ann");
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    const group = screen.getByRole("group", { name: "raidstead.hero-card.group" });
    const buttons = within(group).getAllByRole("button", { name: "raidstead.hero-card.about" });
    expect(buttons).toHaveLength(4);
    await act(async () => {
      fireEvent.click(buttons[3]);
    });
    expect(screen.getByText("raidstead.hero-card.herald")).toBeTruthy();
  });

  it("gives focus back to the hero button when the card closes", async () => {
    asUser("ann");
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    const group = screen.getByRole("group", { name: "raidstead.hero-card.group" });
    const opener = within(group).getAllByRole("button", { name: "raidstead.hero-card.about" })[1];
    opener.focus();
    await act(async () => {
      fireEvent.click(opener);
    });
    // as in a browser, focus is inside the open dialog when it closes
    const close = screen.getByRole("button", { name: "g.close" });
    close.focus();
    expect(document.activeElement).toBe(close);
    await act(async () => {
      fireEvent.click(close);
    });
    expect(screen.queryByText("raidstead.hero-card.scout")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("shows other alliances as towns in the sky, with a card for each", async () => {
    asUser("ann");
    api.leaderboard.mockResolvedValueOnce({
      season: 1,
      alliances: [
        {
          community: "hive-111",
          title: "Photo Club",
          members: 40,
          kills: 3,
          damage: 900,
          league: "medium"
        },
        {
          community: "hive-123456",
          title: "Ink & Oak",
          members: 30,
          kills: 2,
          damage: 500,
          league: "medium"
        }
      ]
    });
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    expect(api.leaderboard).not.toHaveBeenCalled(); // only once the town opens
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "raidstead.actions.town" }));
    });
    await waitFor(() =>
      expect(scene.sync.mock.calls.at(-1)![0].neighbors).toEqual([
        expect.objectContaining({ community: "hive-111", rank: 1 })
      ])
    );
    const onTap = vi.mocked(createScene).mock.calls.at(-1)![1]!.onTap!;
    await act(async () => {
      onTap({ kind: "town", community: "hive-111" });
    });
    expect(screen.getByRole("heading", { name: "Photo Club" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "raidstead.sky.visit" }).getAttribute("href")).toBe(
      "/created/hive-111"
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "g.close" }));
    });
    // and from the keyboard
    const group = screen.getByRole("group", { name: "raidstead.sky.group" });
    const buttons = within(group).getAllByRole("button", { name: "raidstead.sky.about" });
    expect(buttons).toHaveLength(1);
    await act(async () => {
      fireEvent.click(buttons[0]);
    });
    expect(screen.getByRole("heading", { name: "Photo Club" })).toBeTruthy();
  });

  it("drops a sky list that was asked for an alliance the player has left", async () => {
    asUser("ann");
    let late!: (r: unknown) => void;
    api.leaderboard.mockReturnValueOnce(new Promise((r) => (late = r)));
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "raidstead.actions.town" }));
    });
    await waitFor(() => expect(api.leaderboard).toHaveBeenCalledTimes(1));
    // the player's alliance changes (new season, new account) before it answers
    const moved = state();
    moved.alliance!.community = "hive-999";
    api.state.mockResolvedValue(moved);
    api.rally.mockResolvedValueOnce({ applied: { energy: 10 }, balance: 400 });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "raidstead.actions.raid" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.rally/ }));
    });
    await waitFor(() => expect(api.rally).toHaveBeenCalled());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "raidstead.actions.town" }));
    });
    await waitFor(() => expect(api.leaderboard).toHaveBeenCalledTimes(2));
    await act(async () => {
      late({
        season: 1,
        alliances: [
          {
            community: "hive-111",
            title: "Photo Club",
            members: 40,
            kills: 3,
            damage: 9,
            league: "medium"
          }
        ]
      });
    });
    expect(scene.sync.mock.calls.at(-1)![0].neighbors).toEqual([]);
  });

  it("asks for a new sky when a new season starts", async () => {
    asUser("ann");
    api.leaderboard.mockResolvedValueOnce({
      season: 1,
      alliances: [
        {
          community: "hive-111",
          title: "Photo Club",
          members: 40,
          kills: 3,
          damage: 9,
          league: "medium"
        }
      ]
    });
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "raidstead.actions.town" }));
    });
    await waitFor(() => expect(scene.sync.mock.calls.at(-1)![0].neighbors).toHaveLength(1));
    expect(api.leaderboard).toHaveBeenLastCalledWith({ season: 1 });
    // same alliance, next season
    const next = state();
    next.calendar = { ...next.calendar, season: 2, day: 1 };
    api.state.mockResolvedValue(next);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.quests/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /raidstead.quests.claim/ }));
    });
    await waitFor(() => expect(api.leaderboard).toHaveBeenLastCalledWith({ season: 2 }));
    expect(scene.sync.mock.calls.at(-1)![0].neighbors).toEqual([]);
  });

  it("keeps a guest's own session when no Ecency user was ever logged in", async () => {
    asUser(null);
    render(<RaidsteadGame />);
    await waitFor(() => expect(api.state).toHaveBeenCalled());
    expect(clearSession).not.toHaveBeenCalled();
  });

  it("retries a rally with the same key after a network failure, and a new key after an answer", async () => {
    asUser("ann");
    render(<RaidsteadGame />);
    const rally = await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    api.rally.mockRejectedValueOnce({ status: 0, code: "offline", message: "x" });
    await act(async () => {
      fireEvent.click(rally);
    });
    await waitFor(() => expect(api.rally).toHaveBeenCalledTimes(1));
    api.rally.mockResolvedValueOnce({ applied: { energy: 10 }, balance: 400 });
    await waitFor(() => expect((rally as HTMLButtonElement).disabled).toBe(false));
    await act(async () => {
      fireEvent.click(rally);
    });
    await waitFor(() => expect(api.rally).toHaveBeenCalledTimes(2));
    expect(api.rally.mock.calls[1][0]).toBe(api.rally.mock.calls[0][0]);
    api.rally.mockRejectedValueOnce({ status: 409, code: "rallied", message: "x" });
    await waitFor(() => expect((rally as HTMLButtonElement).disabled).toBe(false));
    await act(async () => {
      fireEvent.click(rally);
    });
    await waitFor(() => expect(api.rally).toHaveBeenCalledTimes(3));
    expect(api.rally.mock.calls[2][0]).not.toBe(api.rally.mock.calls[1][0]);
    // an answer (here a refusal) drops the key: the next try is a new spend
    api.rally.mockRejectedValueOnce({ status: 409, code: "rallied", message: "x" });
    await waitFor(() => expect((rally as HTMLButtonElement).disabled).toBe(false));
    await act(async () => {
      fireEvent.click(rally);
    });
    await waitFor(() => expect(api.rally).toHaveBeenCalledTimes(4));
    expect(api.rally.mock.calls[3][0]).not.toBe(api.rally.mock.calls[2][0]);
  });

  describe("playing alongside allies", () => {
    const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    const ready = () => screen.findByRole("button", { name: /raidstead.actions.rally/ });
    const attackButton = (type: string) => screen.getByRole("button", { name: `raidstead.actions.attack-${type}` });
    // Timers the page itself has left. The test DOM starts a 0 ms one of its own
    // for every storage write (its notice to other windows): those go first.
    const pageTimers = async () => {
      await tick(1);
      return vi.getTimerCount();
    };

    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      asUser("ann");
    });
    afterEach(() => {
      undoTabHidden();
      vi.useRealTimers();
    });

    it("asks for the state again every 20 seconds while a pest is in town, but not from a background tab", async () => {
      render(<RaidsteadGame />);
      await ready();
      const before = api.state.mock.calls.length;
      await tick(19_000);
      expect(api.state.mock.calls.length).toBe(before);
      await tick(1500);
      expect(api.state.mock.calls.length).toBe(before + 1);
      tabHidden(true);
      await tick(45_000);
      expect(api.state.mock.calls.length).toBe(before + 1);
      // back in front: it catches up at once
      tabHidden(false);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(api.state.mock.calls.length).toBe(before + 2);
    });

    it("asks less often once the week's pest is gone", async () => {
      const gone = state();
      gone.alliance.boss.alive = false;
      api.state.mockResolvedValue(gone);
      render(<RaidsteadGame />);
      await ready();
      const before = api.state.mock.calls.length;
      await tick(45_000);
      expect(api.state.mock.calls.length).toBe(before);
      await tick(16_000);
      expect(api.state.mock.calls.length).toBe(before + 1);
    });

    it("shows an ally's progress when the next answer brings it", async () => {
      render(<RaidsteadGame />);
      await ready();
      expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("100");
      const hit = state();
      hit.alliance.boss.hp = 300;
      api.state.mockResolvedValue(hit);
      await tick(20_500);
      expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("50");
    });

    it("does not spend energy on the wasp before a scout: it says so and asks for the state", async () => {
      const wasp = state();
      wasp.alliance.boss.waspHp = 3;
      Object.assign(wasp.member, { scoutFree: true });
      api.state.mockResolvedValue(wasp);
      render(<RaidsteadGame />);
      await ready();
      const before = api.state.mock.calls.length;
      await act(async () => {
        fireEvent.click(attackButton("ink"));
      });
      expect(api.attack).not.toHaveBeenCalled();
      expect(scene.attack).not.toHaveBeenCalled();
      expect(screen.getByText("raidstead.toast.wasp-scout-free")).toBeTruthy();
      expect(api.state.mock.calls.length).toBe(before + 1);
      expect(shown("raidstead.energy.value")).toEqual({ n: 5, max: 15 }); // no energy spent
      // a player who keeps tapping is told again, without another ask each time
      await tick(600);
      await act(async () => {
        fireEvent.click(attackButton("signal"));
      });
      expect(api.attack).not.toHaveBeenCalled();
      expect(api.state.mock.calls.length).toBe(before + 1);
      await tick(3000);
      await act(async () => {
        fireEvent.click(attackButton("signal"));
      });
      expect(api.state.mock.calls.length).toBe(before + 2);
      // the scout is offered although the day's scouts could be used up
      const scout = screen.getByRole("button", { name: /raidstead.actions.scout raidstead.actions.scout-wasp/ });
      expect((scout as HTMLButtonElement).disabled).toBe(false);
    });

    it("attacks the wasp once the weakness is scouted", async () => {
      const wasp = state();
      wasp.alliance.boss.waspHp = 3;
      Object.assign(wasp.alliance.boss, { weakness: "ink" });
      api.state.mockResolvedValue(wasp);
      api.attack.mockResolvedValueOnce({ hit: "wasp", dodged: false, waspHp: 2, energy: 4, hp: 600, maxHp: 600 });
      render(<RaidsteadGame />);
      await ready();
      // the weakness badge wears the colour of the button to press
      const badge = document.querySelector(".rs-weak.known") as HTMLElement;
      expect(badge.style.getPropertyValue("--c")).toBe(attackButton("ink").style.getPropertyValue("--c"));
      expect(badge.style.getPropertyValue("--c")).not.toBe(attackButton("forge").style.getPropertyValue("--c"));
      await act(async () => {
        fireEvent.click(attackButton("ink"));
      });
      expect(api.attack).toHaveBeenCalledWith("ink", 0);
      expect(scene.attack).toHaveBeenCalledWith("ink", "wasp", 0);
    });

    describe("the weakness from answers that arrive in any order", () => {
      // the server's weakness version: season, day and how often it has shifted
      const V = 1_001_000_000;
      const shift = { hit: "boss", damage: 12, weak: true, paired: null, killed: false, phaseShift: true, gnatsSpawned: 0, waspArrived: false, energy: 4, hp: 444, maxHp: 600 };
      const badge = () => document.querySelector(".rs-weak.known") as HTMLElement | null;
      const colour = (type: string) => attackButton(type).style.getPropertyValue("--c");
      const shows = (type: string | null) =>
        type === null ? expect(badge()).toBeNull() : expect(badge()?.style.getPropertyValue("--c")).toBe(colour(type));
      const pending = () => {
        let answer!: (r: unknown) => void;
        api.attack.mockReturnValueOnce(new Promise((r) => (answer = r)));
        return (r: unknown) => act(async () => answer(r));
      };
      const read = (weakness: string | null, weaknessVersion: number) => {
        const s = state();
        Object.assign(s.alliance.boss, { weakness, weaknessVersion });
        return s;
      };
      // a state read the page asks on its own while the player plays
      const poll = async () => {
        let answer!: (s: unknown) => void;
        api.state.mockImplementationOnce(() => new Promise((r) => (answer = r)));
        await act(async () => {
          vi.advanceTimersByTime(20_500);
        });
        return (s: unknown) => act(async () => answer(s));
      };
      const start = async (weakness: string | null) => {
        api.state.mockResolvedValue(read(weakness, V));
        render(<RaidsteadGame />);
        await ready();
        // reads asked from here on stay unanswered unless a test answers them
        api.state.mockImplementation(() => new Promise(() => {}));
      };
      const tap = (type: string) =>
        act(async () => {
          vi.advanceTimersByTime(1000);
          fireEvent.click(attackButton(type));
        });

      it("shows what a shifting hit did to the weakness before the state is asked again", async () => {
        await start("ink");
        api.attack.mockResolvedValueOnce({ ...shift, weakness: "signal", weaknessVersion: V + 1 });
        await tap("ink");
        shows("signal");                           // the player's own hit shifted it and they saw it
        api.attack.mockResolvedValueOnce({ ...shift, hp: 140, weaknessVersion: V + 2 });
        await tap("signal");
        shows(null);                               // a shift the player did not see
      });

      it("a hit that knows nothing newer changes nothing", async () => {
        await start("ink");
        api.attack.mockResolvedValueOnce({ ...shift, phaseShift: false, weaknessVersion: V });
        await tap("ink");
        shows("ink");
        // an older server sends no version: the badge waits for the state
        api.attack.mockResolvedValueOnce({ ...shift, weakness: "signal" });
        await tap("ink");
        shows("ink");
      });

      it("an older hit answered last does not undo the newer one", async () => {
        await start("ink");
        const first = pending(), second = pending();
        await tap("ink");
        await tap("ink");
        await second({ ...shift, weakness: "forge", weaknessVersion: V + 2 });
        shows("forge");
        await first({ ...shift, weakness: "signal", weaknessVersion: V + 1 });
        shows("forge");
      });

      it("a scout made after the hit landed is kept; one made before it is not", async () => {
        await start(null);
        let hit = pending();
        await tap("ink");
        api.scout.mockResolvedValueOnce({ weakness: "forge", weaknessVersion: V + 1, scoutsLeft: 0 });
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.scout/ }));
        });
        shows("forge");
        await hit({ ...shift, weaknessVersion: V + 1 }); // the shift the scout already saw
        shows("forge");
        hit = pending();
        await tap("forge");
        await hit({ ...shift, weaknessVersion: V + 2 }); // a newer shift the player did not see
        shows(null);
      });

      it("a state read made before the hit landed does not undo it, whichever answers first", async () => {
        await start("ink");
        let hit = pending();
        await tap("ink");
        const late = await poll();
        await hit({ ...shift, weakness: "signal", weaknessVersion: V + 1 });
        shows("signal");
        await late(read("ink", V));                // answered after the hit
        shows("signal");
        hit = pending();
        await tap("signal");
        const early = await poll();
        await early(read("signal", V + 1));        // answered before the hit
        await hit({ ...shift, weakness: "forge", weaknessVersion: V + 2 });
        shows("forge");
      });

      it("a newer weakness from the state (a Queen reshuffle, an ally's shift) is not undone by a late hit", async () => {
        await start("ink");
        const hit = pending();
        await tap("ink");
        const early = await poll();
        await early(read(null, V + 2));            // the hit landed, then the Queen reshuffled
        shows(null);
        await hit({ ...shift, weakness: "signal", weaknessVersion: V + 1 });
        shows(null);
      });

      it("a hit that tells a weakness learned by a scout still on its way shows it", async () => {
        await start(null);
        let scouted!: (r: unknown) => void;
        api.scout.mockReturnValueOnce(new Promise((r) => (scouted = r)));
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.scout/ }));
        });
        // the scout went through on the server; the hit's answer comes back first
        api.attack.mockResolvedValueOnce({ ...shift, phaseShift: false, weakness: "forge", weaknessVersion: V });
        await tap("forge");
        shows("forge");
        await act(async () => scouted({ weakness: "forge", weaknessVersion: V, scoutsLeft: 0 }));
        shows("forge");
        // a state read made before the scout, at the same version, does not hide it again
        const answer = await poll();
        await answer(read(null, V));
        shows("forge");
      });

      it("a scout the server made before a shift the page already shows is not news", async () => {
        await start(null);
        const hit = pending();
        await tap("ink");
        let scouted!: (r: unknown) => void;
        api.scout.mockReturnValueOnce(new Promise((r) => (scouted = r)));
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.scout/ }));
        });
        await hit({ ...shift, weaknessVersion: V + 2 }); // shifted after the scout was answered
        await act(async () => scouted({ weakness: "signal", weaknessVersion: V + 1, scoutsLeft: 0 }));
        shows(null);
      });

      it("a newer weakness of another game session is not kept over this one's state", async () => {
        await start("ink");
        api.attack.mockResolvedValueOnce({ ...shift, weakness: "signal", weaknessVersion: V + 1 });
        await tap("ink");
        shows("signal");
        box.stored = { account: "bob", token: "rs1_bob", expiresAt: expiry() };
        const answer = await poll();
        await answer(read("forge", V));            // bob's own read of the same town
        shows("forge");
      });

      it("is not applied once another game session has started", async () => {
        await start("ink");
        const hit = pending();
        await tap("ink");
        box.stored = { account: "bob", token: "rs1_bob", expiresAt: expiry() };
        await hit({ ...shift, weakness: "signal", weaknessVersion: V + 1 });
        shows("ink");
      });
    });

    it("says a plain scout is needed when the server does not offer a free one", async () => {
      const wasp = state();
      wasp.alliance.boss.waspHp = 3;
      api.state.mockResolvedValue(wasp);
      render(<RaidsteadGame />);
      await ready();
      await act(async () => {
        fireEvent.click(attackButton("ink"));
      });
      expect(api.attack).not.toHaveBeenCalled();
      expect(screen.getByText("raidstead.toast.wasp-scout-first")).toBeTruthy();
    });

    it("goes for the other twin while an ally's hit waits, timed by the server's clock", async () => {
      const twins = state();
      Object.assign(twins.alliance.boss, { kind: "twins", echo: { side: 0, by: "bob", until: Date.now() + 5000, hits: 1 } });
      Object.assign(twins, { now: Date.now() });
      api.state.mockResolvedValue(twins);
      api.attack.mockResolvedValue({ hit: "echo", side: 1, energy: 4, hp: 600, maxHp: 600 });
      render(<RaidsteadGame />);
      await ready();
      await act(async () => {
        fireEvent.click(attackButton("ink"));
      });
      expect(api.attack).toHaveBeenLastCalledWith("ink", 1);
    });

    it("takes its own turn once the ally's hit has run out on the server's clock", async () => {
      const twins = state();
      // this device runs ten seconds behind the server: by its own clock the hit would still wait
      Object.assign(twins.alliance.boss, { kind: "twins", echo: { side: 0, by: "bob", until: Date.now() + 5000, hits: 1 } });
      Object.assign(twins, { now: Date.now() + 10_000 });
      api.state.mockResolvedValue(twins);
      api.attack.mockResolvedValue({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 });
      render(<RaidsteadGame />);
      await ready();
      await act(async () => {
        fireEvent.click(attackButton("ink"));
      });
      expect(api.attack).toHaveBeenLastCalledWith("ink", 0);
    });

// ---- town news ----
    // how far ann has read hive-123456's news in season 1 (as the page stores it)
    const NEWS = "ecency_raidstead_news";
    const readUpTo = (mark: number | string, more: Record<string, unknown> = {}) =>
      localStorage.setItem(NEWS, JSON.stringify({ "1:hive-123456:ann": mark, ...more }));
    const marks = () => JSON.parse(localStorage.getItem(NEWS) ?? "{}");
    const withNotes = (notes: unknown[]) => {
      const s = state();
      Object.assign(s.alliance, { notes });
      return s;
    };
    // every answer is a fresh object, as from the network
    const answer = (s: unknown) => api.state.mockImplementation(async () => structuredClone(s));
    // "While you were away" on coming back, "Town news" for what waited while the player was here
    const newsCard = () => screen.queryByRole("dialog", { name: /^raidstead\.news\.(away|title)$/ });
    const toast = () => document.querySelector(".rs-toast")!.textContent;
    const copied = { seq: 1, day: 1, kind: "copied", n: 45, text: "x" };
    const killedByBob = { seq: 2, day: 2, kind: "killed", what: "beetle", who: "bob", text: "x" };
    const chestByAnn = { seq: 3, day: 2, kind: "chest", who: "ann", text: "x" };
    const chestByCat = { seq: 3, day: 2, kind: "chest", who: "cat", text: "x" };

    it("tells what happened while the player was away once, as a card", async () => {
      readUpTo(0);
      answer(withNotes([copied, killedByBob, chestByAnn]));
      const first = render(<RaidsteadGame />);
      const card = await screen.findByRole("dialog", { name: "raidstead.news.away" });
      // newest first, without the player's own doing
      expect(within(card).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "raidstead.news.day raidstead.news.killed",
        "raidstead.news.day raidstead.news.copied"
      ]);
      await act(async () => {
        fireEvent.click(within(card).getByRole("button", { name: "raidstead.news.ok" }));
      });
      expect(newsCard()).toBeNull();
      expect(marks()["1:hive-123456:ann"]).toBe(3);
      first.unmount();
      // seen: a reload does not tell it again, and neither does the next ask
      render(<RaidsteadGame />);
      await ready();
      await tick(20_500);
      expect(newsCard()).toBeNull();
      expect(toast()).toBe("");
    });

    it("starts the news from now for a member who has just joined, or on a new device", async () => {
      answer(withNotes([copied, killedByBob]));
      render(<RaidsteadGame />);
      await ready();
      await tick(50);
      // what is on the list happened before: no card, nothing told
      expect(newsCard()).toBeNull();
      expect(toast()).toBe("");
      expect(marks()["1:hive-123456:ann"]).toBe(2);
      answer(withNotes([copied, killedByBob, chestByCat]));
      await tick(20_500);
      expect(toast()).toBe("raidstead.news.chest");
    });

    it("tells one line that arrives while playing as a toast, and never the player's own doing", async () => {
      answer(withNotes([]));
      render(<RaidsteadGame />);
      await ready();
      const own = { seq: 1, day: 3, kind: "killed", what: "beetle", who: "ann", text: "x" };
      answer(withNotes([own]));
      await tick(20_500);
      expect(toast()).toBe("");
      expect(marks()["1:hive-123456:ann"]).toBe(1);
      answer(withNotes([own, { seq: 2, day: 3, kind: "chest", who: "bob", text: "x" }]));
      await tick(20_500);
      expect(toast()).toBe("raidstead.news.chest");
      expect(newsCard()).toBeNull();
      expect(marks()["1:hive-123456:ann"]).toBe(2);
    });

    it("tells several lines that arrive together as a card, so none is lost", async () => {
      answer(withNotes([]));
      render(<RaidsteadGame />);
      await ready();
      answer(withNotes([copied, killedByBob]));
      await tick(20_500);
      // the player was here all along: the card does not say they were away
      const card = await screen.findByRole("dialog", { name: "raidstead.news.title" });
      expect(within(card).getAllByRole("listitem")).toHaveLength(2);
    });

    it("keeps a line of news up next to an attack's own message", async () => {
      answer(withNotes([]));
      render(<RaidsteadGame />);
      await ready();
      answer(withNotes([{ seq: 1, day: 3, kind: "chest", who: "bob", text: "x" }]));
      await tick(20_500);
      expect(toast()).toBe("raidstead.news.chest");
      api.attack.mockResolvedValueOnce({ hit: "boss", damage: 6, weak: false, paired: null, killed: false, phaseShift: false, gnatsSpawned: 0, waspArrived: false, energy: 4, hp: 594, maxHp: 600 });
      await act(async () => {
        fireEvent.click(attackButton("ink"));
      });
      // the hit's message does not wipe the news the player has had half a second to read
      expect(toast()).toBe("raidstead.toast.hit raidstead.news.chest");
      await tick(8000);
      expect(toast()).toBe("");
    });

    it("holds a single line that arrives with a new week until the week's card is closed", async () => {
      readUpTo(0);
      answer(withNotes([]));
      render(<RaidsteadGame />);
      await ready();
      const next = withNotes([{ seq: 1, day: 8, kind: "escaped", what: "beetle", text: "x" }]);
      Object.assign(next.alliance, { week: 2 });
      Object.assign(next.alliance.boss, { kind: "slug" });
      Object.assign(next.calendar, { week: 2, day: 8 });
      answer(next);
      await tick(20_500);
      const week = await screen.findByRole("dialog", { name: "raidstead.bosses.slug.name" });
      expect(toast()).toBe("");                // not said behind the card
      expect(marks()["1:hive-123456:ann"]).toBe(0);
      await act(async () => {
        fireEvent.click(within(week).getByRole("button", { name: "raidstead.boss.go" }));
      });
      const card = await screen.findByRole("dialog", { name: "raidstead.news.title" });
      expect(within(card).getByText(/raidstead.news.escaped/)).toBeTruthy();
    });

    it("keeps news that arrives in a background tab for when the tab shows again", async () => {
      const midnight = withNotes([]);
      midnight.calendar.nextDayAt = new Date(Date.now() + 1000).toISOString();
      answer(midnight);
      render(<RaidsteadGame />);
      await ready();
      tabHidden(true);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      // the new day's ask still goes out from a background tab, and brings the night's news
      const morning = withNotes([{ seq: 1, day: 3, kind: "webbed", what: "tower", text: "x" }]);
      morning.calendar.nextDayAt = new Date(Date.now() + 86_400_000).toISOString();
      answer(morning);
      await tick(31_000);
      expect(toast()).toBe("");                // not said to nobody
      expect(newsCard()).toBeNull();
      expect(marks()["1:hive-123456:ann"]).toBe(0); // and not counted as read
      tabHidden(false);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      const card = await screen.findByRole("dialog", { name: "raidstead.news.title" });
      expect(within(card).getByText(/raidstead.news.webbed/)).toBeTruthy();
      expect(marks()["1:hive-123456:ann"]).toBe(1);
    });

    it("does not show news kept in a background tab when another tab has shown it meanwhile", async () => {
      const midnight = withNotes([]);
      midnight.calendar.nextDayAt = new Date(Date.now() + 1000).toISOString();
      answer(midnight);
      render(<RaidsteadGame />);
      await ready();
      tabHidden(true);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      const morning = withNotes([copied, killedByBob]);
      morning.calendar.nextDayAt = new Date(Date.now() + 86_400_000).toISOString();
      answer(morning);
      await tick(31_000);
      // the player reads both lines in another tab, then comes back to this one
      readUpTo(2);
      tabHidden(false);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await tick(50);
      expect(newsCard()).toBeNull();
      expect(marks()["1:hive-123456:ann"]).toBe(2);
    });

    it("shows only what another tab has not, when it has shown part of what waited here", async () => {
      const midnight = withNotes([]);
      midnight.calendar.nextDayAt = new Date(Date.now() + 1000).toISOString();
      answer(midnight);
      render(<RaidsteadGame />);
      await ready();
      tabHidden(true);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      const morning = withNotes([copied, killedByBob]);
      morning.calendar.nextDayAt = new Date(Date.now() + 86_400_000).toISOString();
      answer(morning);
      await tick(31_000);
      readUpTo(1);
      tabHidden(false);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      const card = await screen.findByRole("dialog", { name: "raidstead.news.title" });
      expect(within(card).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["raidstead.news.day raidstead.news.killed"]);
    });

    it("holds news that arrives while another card is open until it is closed", async () => {
      answer(withNotes([]));
      render(<RaidsteadGame />);
      await ready();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.quests/ }));
      });
      answer(withNotes([killedByBob]));
      await tick(20_500);
      expect(toast()).toBe("");                // a toast would sit behind the open card
      expect(newsCard()).toBeNull();
      // the next answer repeats that line and adds one: each is told once
      answer(withNotes([killedByBob, chestByCat]));
      await tick(20_500);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "g.close" }));
      });
      const card = await screen.findByRole("dialog", { name: "raidstead.news.title" });
      expect(within(card).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "raidstead.news.day raidstead.news.chest",
        "raidstead.news.day raidstead.news.killed"
      ]);
      expect(marks()["1:hive-123456:ann"]).toBe(3);
    });

    it("keeps a line waiting for its card when the next answer brings only the player's own doing", async () => {
      readUpTo(0);
      answer(withNotes([]));
      render(<RaidsteadGame />);
      await ready();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.quests/ }));
      });
      answer(withNotes([killedByBob]));
      await tick(20_500);                      // bob's line waits behind the card
      // an answer that no longer lists it, only the player's own later doing
      answer(withNotes([chestByAnn]));
      await tick(20_500);
      expect(marks()["1:hive-123456:ann"]).toBe(0);   // not read past what is still waiting
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "g.close" }));
      });
      const card = await screen.findByRole("dialog", { name: "raidstead.news.title" });
      expect(within(card).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["raidstead.news.day raidstead.news.killed"]);
    });

    it("does not open one alliance's waiting news when the next render brings another alliance", async () => {
      readUpTo(0, { "1:hive-999:ann": 0 });
      const midnight = withNotes([]);
      midnight.calendar.nextDayAt = new Date(Date.now() + 1000).toISOString();
      answer(midnight);
      render(<RaidsteadGame />);
      await ready();
      tabHidden(true);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      // two lines wait in the background tab
      const morning = withNotes([copied, killedByBob]);
      morning.calendar.nextDayAt = new Date(Date.now() + 86_400_000).toISOString();
      answer(morning);
      await tick(31_000);
      // the tab shows again and, in the same render, the page is on another alliance with a line of its own
      const moved = withNotes([{ seq: 1, day: 3, kind: "webbed", what: "tower", text: "x" }]);
      moved.alliance.community = "hive-999";
      moved.calendar.nextDayAt = morning.calendar.nextDayAt;
      answer(moved);
      tabHidden(false);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await tick(50);
      const card = await screen.findByRole("dialog", { name: /^raidstead\.news\.(away|title)$/ });
      expect(within(card).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["raidstead.news.day raidstead.news.webbed"]);
      expect(marks()).toEqual({ "1:hive-123456:ann": 0, "1:hive-999:ann": 1 });
    });

    it("starts no message timer for an answer that comes back after the page closed", async () => {
      const view = render(<RaidsteadGame />);
      await ready();
      let done!: (r: unknown) => void;
      api.rally.mockReturnValueOnce(new Promise((r) => (done = r)));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.rally/ }));
      });
      view.unmount();
      await act(async () => {
        done({ applied: { energy: 10 }, balance: 400 });
      });
      expect(await pageTimers()).toBe(0);
    });

    it("stops both message timers when the page closes", async () => {
      answer(withNotes([]));
      const view = render(<RaidsteadGame />);
      await ready();
      answer(withNotes([{ seq: 1, day: 3, kind: "chest", who: "bob", text: "x" }]));
      await tick(20_500);
      expect(toast()).toBe("raidstead.news.chest");
      api.attack.mockResolvedValueOnce({ hit: "boss", damage: 6, weak: false, paired: null, killed: false, phaseShift: false, gnatsSpawned: 0, waspArrived: false, energy: 4, hp: 594, maxHp: 600 });
      await act(async () => {
        fireEvent.click(attackButton("ink"));
      });
      view.unmount();
      expect(await pageTimers()).toBe(0);
    });

    it("does not open waiting news on the way out when the player signs out", async () => {
      readUpTo(0);
      answer(withNotes([]));
      render(<RaidsteadGame />);
      await ready();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.menu/ }));
      });
      answer(withNotes([killedByBob]));
      await tick(20_500);                      // news waits behind the menu
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "raidstead.signin.sign-out" }));
      });
      await tick(50);
      expect(newsCard()).toBeNull();
      expect(marks()["1:hive-123456:ann"]).toBe(0);   // not read: it is told at the next visit
    });

    it("closes a card that was open for a session that is no longer the Ecency user's", async () => {
      readUpTo(0);
      answer(withNotes([copied]));
      const view = render(<RaidsteadGame />);
      await screen.findByRole("dialog", { name: "raidstead.news.away" });
      // another Ecency user on this tab: ann's game session ends, and bob signs in for his own
      asUser("bob");
      view.rerender(<RaidsteadGame />);
      await waitFor(() => expect(clearSession).toHaveBeenCalled());
      box.stored = { account: "bob", token: "rs1_bob", expiresAt: expiry(), ecency: true };
      const bobs = withNotes([]);
      bobs.account.name = "bob";
      answer(bobs);
      vi.mocked(signIn).mockResolvedValueOnce(box.stored as never);
      await act(async () => {
        fireEvent.click(await screen.findByRole("button", { name: /raidstead.signin.play-as/ }));
      });
      await ready();
      await tick(50);
      expect(newsCard()).toBeNull();           // ann's town news is not shown to bob
    });

    it("keeps lines an older server sent once, behind an open card, through its next empty answers", async () => {
      const line = (day: number, text: string) => ({ day, text });
      answer(withNotes([line(1, "Yesterday's line.")]));
      render(<RaidsteadGame />);
      await ready();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.quests/ }));
      });
      // that server sends news only on the request that rolled the day
      answer(withNotes([line(2, "The beetle copied itself.")]));
      await tick(20_500);
      answer(withNotes([]));
      await tick(20_500);
      await tick(20_500);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "g.close" }));
      });
      const card = await screen.findByRole("dialog", { name: "raidstead.news.title" });
      expect(within(card).getByText(/The beetle copied itself\./)).toBeTruthy();
    });

    it("never moves the mark back when another tab reads further between its look and its write", async () => {
      readUpTo(0);
      answer(withNotes([]));
      render(<RaidsteadGame />);
      await ready();
      await tick(50);                          // the first state has been looked at
      // from now on the shared mark reads 5 (another tab), except for this page's next look
      const real = Storage.prototype.getItem;
      let looks = 0;
      const written: string[] = [];
      const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, k: string) {
        if (k !== NEWS) return real.call(this, k);
        return JSON.stringify({ "1:hive-123456:ann": looks++ === 0 ? 0 : 5 });
      });
      const realSet = Storage.prototype.setItem;
      const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
        if (k === NEWS) written.push(v);
        return realSet.call(this, k, v);
      });
      try {
        answer(withNotes([{ seq: 1, day: 3, kind: "chest", who: "bob", text: "x" }]));
        await tick(20_500);
        expect(toast()).toBe("raidstead.news.chest");
        expect(written.map((w) => JSON.parse(w)["1:hive-123456:ann"])).toEqual([5]);
      } finally {
        get.mockRestore();
        set.mockRestore();
      }
    });

    it("shows the week's card first, then the news", async () => {
      localStorage.removeItem("ecency_raidstead_seen_week");
      readUpTo(0);
      answer(withNotes([copied]));
      render(<RaidsteadGame />);
      const week = await screen.findByRole("dialog", { name: "raidstead.bosses.beetle.name" });
      expect(newsCard()).toBeNull();
      await act(async () => {
        fireEvent.click(within(week).getByRole("button", { name: "raidstead.boss.go" }));
      });
      expect(await screen.findByRole("dialog", { name: "raidstead.news.away" })).toBeTruthy();
    });

    it("still tells the news after a reload that came before the week's card was closed", async () => {
      localStorage.removeItem("ecency_raidstead_seen_week");
      readUpTo(0);
      answer(withNotes([copied]));
      const first = render(<RaidsteadGame />);
      await screen.findByRole("dialog", { name: "raidstead.bosses.beetle.name" });
      expect(marks()["1:hive-123456:ann"]).toBe(0);   // news not shown yet is not read yet
      first.unmount();
      render(<RaidsteadGame />);
      expect(await screen.findByRole("dialog", { name: "raidstead.news.away" })).toBeTruthy();
    });

    it("does not carry news waiting for one alliance over to another", async () => {
      localStorage.removeItem("ecency_raidstead_seen_week");
      readUpTo(0);
      answer(withNotes([copied]));
      render(<RaidsteadGame />);
      const week = await screen.findByRole("dialog", { name: "raidstead.bosses.beetle.name" });
      // the news waits behind the week's card when the page learns of another alliance
      const moved = withNotes([]);
      moved.alliance.community = "hive-999";
      answer(moved);
      await tick(20_500);
      await act(async () => {
        fireEvent.click(within(week).getByRole("button", { name: "raidstead.boss.go" }));
      });
      await tick(50);
      expect(newsCard()).toBeNull();
    });

    it("shows another alliance only its own news, even when it has news of its own to tell", async () => {
      localStorage.removeItem("ecency_raidstead_seen_week");
      readUpTo(0, { "1:hive-999:ann": 0 });
      answer(withNotes([copied]));
      render(<RaidsteadGame />);
      const week = await screen.findByRole("dialog", { name: "raidstead.bosses.beetle.name" });
      // the first alliance's line waits behind the week's card; then the page is on another alliance
      const moved = withNotes([{ seq: 1, day: 2, kind: "webbed", what: "tower", text: "x" }]);
      moved.alliance.community = "hive-999";
      answer(moved);
      await tick(20_500);
      await act(async () => {
        fireEvent.click(within(week).getByRole("button", { name: "raidstead.boss.go" }));
      });
      const card = await screen.findByRole("dialog", { name: /^raidstead\.news\.(away|title)$/ });
      expect(within(card).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["raidstead.news.day raidstead.news.webbed"]);
      expect(marks()).toEqual({ "1:hive-123456:ann": 0, "1:hive-999:ann": 1 });
    });

    it("does not repeat news when the browser refuses to store how far the player has read", async () => {
      readUpTo(0);
      const real = Storage.prototype.setItem;
      const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
        if (k === NEWS) throw new Error("quota exceeded");
        return real.call(this, k, v);
      });
      try {
        answer(withNotes([copied]));
        render(<RaidsteadGame />);
        const card = await screen.findByRole("dialog", { name: "raidstead.news.away" });
        await act(async () => {
          fireEvent.click(within(card).getByRole("button", { name: "raidstead.news.ok" }));
        });
        for (let i = 0; i < 3; i++) {
          await tick(20_500);
          expect(newsCard()).toBeNull();
          expect(toast()).toBe("");
        }
      } finally {
        refuse.mockRestore();
      }
    });

    it("tells nothing again when an answer is older than what another tab has shown", async () => {
      readUpTo(3);                             // another tab has shown the first three lines
      answer(withNotes([copied, killedByBob]));
      render(<RaidsteadGame />);
      await ready();
      await tick(50);
      expect(newsCard()).toBeNull();
      expect(toast()).toBe("");
      expect(marks()["1:hive-123456:ann"]).toBe(3);   // the mark does not move back
    });

    it("keeps every account's own mark, and only this season's", async () => {
      readUpTo(0, { "1:hive-777:cat": 5, "0:hive-123456:ann": 9 });
      answer(withNotes([copied]));
      render(<RaidsteadGame />);
      const card = await screen.findByRole("dialog", { name: "raidstead.news.away" });
      await act(async () => {
        fireEvent.click(within(card).getByRole("button", { name: "raidstead.news.ok" }));
      });
      expect(marks()).toEqual({ "1:hive-123456:ann": 1, "1:hive-777:cat": 5 });
    });

    it("works with a server that does not number its news", async () => {
      const line = (day: number, text: string) => ({ day, text });
      answer(withNotes([line(1, "The beetle copied itself.")]));
      render(<RaidsteadGame />);
      await ready();
      await tick(50);
      expect(newsCard()).toBeNull();           // the first state: the news starts from now
      answer(withNotes([line(1, "The beetle copied itself."), line(2, "The Drama Spider webbed your tower.")]));
      await tick(20_500);
      expect(toast()).toBe("The Drama Spider webbed your tower.");
      await tick(20_500);
      expect(newsCard()).toBeNull();
    });

    it("keeps the town's news in the Library", async () => {
      readUpTo(1);
      answer(withNotes([{ seq: 1, day: 2, kind: "webbed", what: "tower", text: "x" }]));
      render(<RaidsteadGame />);
      await ready();
      const onTap = vi.mocked(createScene).mock.calls.at(-1)![1]!.onTap!;
      await act(async () => {
        onTap({ kind: "building", id: "library" });
      });
      const card = screen.getByRole("dialog", { name: "raidstead.town.buildings.library.name" });
      expect(within(card).getByRole("heading", { name: "raidstead.news.title" })).toBeTruthy();
      expect(within(card).getByText(/raidstead.news.webbed/)).toBeTruthy();
      // the Library does this at any stage: it is not waiting to be finished
      expect(within(card).queryByText(/raidstead.town.works-when-finished/)).toBeNull();
    });

    // ---- the page's own asks ----
    it("says nothing when one of its own regular asks fails", async () => {
      render(<RaidsteadGame />);
      await ready();
      api.state.mockRejectedValue({ status: 502, code: "error", message: "x" });
      await tick(20_500);
      await tick(20_500);
      expect(toast()).toBe("");
      // an action that went through keeps its own message when the ask after it fails:
      // "something went wrong, try again" would invite a second rally
      api.rally.mockResolvedValueOnce({ applied: { energy: 10 }, balance: 400 });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.rally/ }));
      });
      await waitFor(() => expect(toast()).toBe("raidstead.toast.rally"));
      // an action that fails is told
      api.rally.mockRejectedValueOnce({ status: 409, code: "rallied", message: "You already rallied today." });
      await waitFor(() => expect((screen.getByRole("button", { name: /raidstead.actions.rally/ }) as HTMLButtonElement).disabled).toBe(false));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.rally/ }));
      });
      await waitFor(() => expect(toast()).toBe("You already rallied today."));
    });

    it("does not end the session on a refusal older than an answer already applied", async () => {
      render(<RaidsteadGame />);
      await ready();
      let refuse!: (e: unknown) => void;
      api.state.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
      await tick(20_500);                      // a regular ask is on its way
      // the player acts, and the ask after the action answers first
      api.rally.mockResolvedValueOnce({ applied: { energy: 10 }, balance: 400 });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.rally/ }));
      });
      await waitFor(() => expect(toast()).toBe("raidstead.toast.rally"));
      await act(async () => {
        refuse({ status: 401, code: "unauthorized", message: "x" });
      });
      expect(clearSession).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: /raidstead.actions.rally/ })).toBeTruthy();
      // a refusal to the newest ask still ends it
      api.state.mockRejectedValue({ status: 401, code: "unauthorized", message: "x" });
      await tick(20_500);
      expect(clearSession).toHaveBeenCalled();
    });

    it("does not ask again when the tab shows right after an ask", async () => {
      render(<RaidsteadGame />);
      await ready();
      const before = api.state.mock.calls.length;
      await tick(20_500);
      expect(api.state.mock.calls.length).toBe(before + 1);
      tabHidden(true);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      tabHidden(false);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(api.state.mock.calls.length).toBe(before + 1);
    });

    it("asks once, not twice, when a background tab shows again after midnight", async () => {
      const late = state();
      late.calendar.nextDayAt = new Date(Date.now() + 1000).toISOString();
      api.state.mockResolvedValue(late);
      render(<RaidsteadGame />);
      await ready();
      tabHidden(true);
      await tick(25_000);                      // past midnight, and a regular ask is overdue too
      const before = api.state.mock.calls.length;
      tabHidden(false);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(api.state.mock.calls.length).toBe(before + 1);
    });

    it("does not put spent energy back when an ask from before the tap answers late", async () => {
      const one = state();
      one.member.energy = 1;
      api.state.mockResolvedValue(one);
      render(<RaidsteadGame />);
      await ready();
      let late!: (s: unknown) => void;
      api.state.mockReturnValueOnce(new Promise((r) => (late = r)));
      await tick(20_500);                      // a regular ask is on its way
      const zero = state();
      zero.member.energy = 0;
      api.state.mockResolvedValue(zero);
      let landed!: (r: unknown) => void;
      api.attack.mockReturnValueOnce(new Promise((r) => (landed = r)));
      await act(async () => {
        fireEvent.click(attackButton("ink"));
      });
      expect(shown("raidstead.energy.value")).toEqual({ n: 0, max: 15 });
      // the answer from before the tap arrives while the attack is still on its way:
      // it says one energy, and would offer a second attack the server refuses
      await act(async () => {
        late(one);
      });
      expect(shown("raidstead.energy.value")).toEqual({ n: 0, max: 15 });
      expect((attackButton("ink") as HTMLButtonElement).disabled).toBe(true);
      await act(async () => {
        landed({ hit: "boss", damage: 6, weak: false, paired: null, killed: false, phaseShift: false, gnatsSpawned: 0, waspArrived: false, energy: 0, hp: 594, maxHp: 600 });
      });
      expect(shown("raidstead.energy.value")).toEqual({ n: 0, max: 15 });
    });

    it("says the Queen reshuffled whichever ask brings it", async () => {
      const t0 = Date.now();
      const queen = (counting: boolean) => {
        const s = state();
        Object.assign(s.alliance.boss, { kind: "queen", weakness: counting ? "ink" : null, reshuffleAt: counting ? t0 + 15_000 : null });
        s.alliance.week = 4;
        return s;
      };
      localStorage.setItem("ecency_raidstead_seen_week", JSON.stringify("1-4"));
      // she reshuffles 19.7 s in: her own asks (15 s, 17 s, 19 s) find her counting, the regular ask at 20 s does not
      api.state.mockImplementation(async () => queen(Date.now() - t0 < 19_700));
      render(<RaidsteadGame />);
      await ready();
      await tick(19_400);
      expect(toast()).toBe("");
      await tick(1200);
      expect(toast()).toBe("raidstead.toast.queen-shuffled");
    });

    it("does not say the Queen reshuffled when her countdown ends with the day or with her", async () => {
      const queen = (patch: Record<string, unknown>, day = 23) => {
        const s = state();
        Object.assign(s.alliance.boss, { kind: "queen", weakness: "ink", reshuffleAt: Date.now() + 15_000, ...patch });
        s.alliance.week = 4;
        s.calendar.day = day;
        return s;
      };
      localStorage.setItem("ecency_raidstead_seen_week", JSON.stringify("1-4"));
      answer(queen({}));
      render(<RaidsteadGame />);
      await ready();
      answer(queen({ reshuffleAt: null, weakness: null }, 24));   // a new day ends her countdown
      await tick(15_500);
      expect(toast()).toBe("");
      // she is scouted again on the new day, then chased off while counting
      answer(queen({}, 24));
      await tick(20_500);
      expect(screen.getByText(/raidstead.boss.reshuffle/)).toBeTruthy();
      answer(queen({ reshuffleAt: null, alive: false, killed: true }, 24));
      await tick(20_500);
      expect(screen.getByText("raidstead.boss.chased")).toBeTruthy();
      expect(toast()).toBe("");
    });

    describe("a hit waiting on one of the Echo Twins", () => {
      const twins = (echo: { side: 0 | 1; by: string; until: number } | null, damage = 0, boss = {}) => {
        const s = state();
        Object.assign(s, { now: Date.now() });
        Object.assign(s.alliance.boss, { kind: "twins", echo, ...boss });
        Object.assign(s.alliance, { raiders: [{ account: "ann", damage, attacks: 1 }] });
        return s;
      };
      // the seconds are what is checked here: the clock moves only by tick(), however
      // long a loaded machine takes to render
      beforeEach(() => {
        vi.useRealTimers();
        vi.useFakeTimers();
      });
      const ready = async () => {
        for (let turn = 0; turn < 50 && !screen.queryByRole("button", { name: /raidstead.actions.rally/ }); turn++) await tick(1);
        expect(attackButton("ink")).toBeTruthy();
      };
      const countdown = () => screen.queryByRole("timer")?.textContent ?? null;
      const FADED = "raidstead.toast.echo-faded";
      // ann hits the left twin; until the next answer the server says her hit waits there
      const hitLeft = async () => {
        answer(twins(null));
        render(<RaidsteadGame />);
        await ready();
        api.attack.mockResolvedValueOnce({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 });
        answer(twins({ side: 0, by: "ann", until: Date.now() + 6000 }));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
      };

      it("counts down to the hit on the other twin", async () => {
        await hitLeft();
        expect(countdown()).toBe("raidstead.boss.twin-right");
        expect(shown("raidstead.boss.twin-right")).toEqual({ s: 6 });
        await tick(3100);
        expect(shown("raidstead.boss.twin-right")).toEqual({ s: 3 });
      });

      it("never shows more than the 6 seconds, however long the page was open", async () => {
        await hitLeft();
        await tick(10_000);
        vi.mocked(i18next.t).mockClear();
        api.state.mockImplementation(async () => twins({ side: 0, by: "bob", until: Date.now() + 6000 }));
        await tick(10_000);                                  // the regular ask brings an ally's hit
        const seconds = vi.mocked(i18next.t).mock.calls.filter(([k]) => k === "raidstead.boss.twin-right").map(([, v]) => (v as unknown as { s: number }).s);
        expect(seconds.length).toBeGreaterThan(0);
        expect(Math.max(...seconds)).toBeLessThanOrEqual(6);
      });

      it("counts by the server's clock, whatever this device's says", async () => {
        const s = twins({ side: 1, by: "bob", until: Date.now() + 64_000 });
        Object.assign(s, { now: Date.now() + 60_000 });    // this device is a minute behind
        answer(s);
        render(<RaidsteadGame />);
        await ready();
        expect(countdown()).toBe("raidstead.boss.twin-left");
        expect(shown("raidstead.boss.twin-left")).toEqual({ s: 4 });
      });

      it("says once that the player's own hit faded", async () => {
        await hitLeft();
        const asked = api.state.mock.calls.length;
        await tick(5500);
        expect(api.state.mock.calls.length).toBe(asked);
        api.state.mockImplementation(async () => twins(null));
        await tick(1000);
        expect(countdown()).toBeNull();
        expect(toast()).toBe(FADED);
        await tick(4000);                                    // the line has gone
        expect(toast()).toBe("");
        await tick(20_500);                                  // and the regular ask does not bring it back
        expect(toast()).toBe("");
      });

      it("asks again when the ask at the end of the wait fails", async () => {
        await hitLeft();
        const asked = api.state.mock.calls.length;
        api.state.mockRejectedValue(new Error("offline"));
        await tick(6500);
        expect(toast()).toBe("");
        expect(api.state.mock.calls.length).toBe(asked + 1);
        api.state.mockImplementation(async () => twins(null));
        await tick(2000);
        expect(toast()).toBe(FADED);
        const settledAt = api.state.mock.calls.length;
        await tick(6000);                                    // told: no more asks of its own
        expect(api.state.mock.calls.length).toBe(settledAt);
      });

      it("tells the player in time when an ally's later hit waits on the same twin", async () => {
        answer(twins(null));
        render(<RaidsteadGame />);
        await ready();
        await tick(15_000);                                  // the regular ask comes 5 seconds into the wait
        const end = Date.now() + 6000;
        api.attack.mockResolvedValueOnce({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 });
        answer(twins({ side: 0, by: "ann", until: end }));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        const asked = api.state.mock.calls.length;
        api.state.mockImplementation(async () => twins({ side: 0, by: "bob", until: end + 4500 }));
        await tick(5500);
        expect(api.state.mock.calls.length).toBe(asked + 1); // it brought the ally's hit
        expect(toast()).not.toBe(FADED);
        await tick(1000);
        expect(toast()).toBe(FADED);
        expect(countdown()).toBe("raidstead.boss.twin-right"); // the ally's still counts down
      });

      it("does not call a landed hit faded when its answer comes after the next tap's", async () => {
        answer(twins(null));
        render(<RaidsteadGame />);
        await ready();
        let late!: (r: unknown) => void;
        api.attack.mockReturnValueOnce(new Promise((r) => (late = r)));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        await tick(500);
        api.attack.mockResolvedValueOnce({ hit: "boss", damage: 24, weak: true, paired: { by: "ann", damage: 12, hits: 1 }, killed: false, phaseShift: false, gnatsSpawned: 0, waspArrived: false, energy: 3, hp: 576, maxHp: 600 });
        // both hits landed; an ally's now waits on the twin ann hit first
        answer(twins({ side: 0, by: "bob", until: Date.now() + 6000 }, 24));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        await act(async () => late({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 }));
        api.state.mockImplementation(async () => twins(null, 24));
        await tick(6500);
        expect(toast()).not.toBe(FADED);
      });

      it("follows the hit of the account that plays now, not a late answer to another's", async () => {
        answer(twins(null));
        render(<RaidsteadGame />);
        await ready();
        let late!: (r: unknown) => void;
        api.attack.mockReturnValueOnce(new Promise((r) => (late = r)));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        const bobs = (echo: { side: 0 | 1; by: string; until: number } | null) => {
          const s = twins(echo);
          s.account.name = "bob";
          Object.assign(s.alliance, { raiders: [{ account: "bob", damage: 0, attacks: 1 }] });
          return s;
        };
        // bob plays in this tab now, and his hit waits
        box.stored = { account: "bob", token: "rs1_bob", expiresAt: expiry() };
        api.attack.mockResolvedValueOnce({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 });
        answer(bobs({ side: 0, by: "bob", until: Date.now() + 6000 }));
        await tick(20_500);                                  // his state is shown
        answer(bobs({ side: 0, by: "bob", until: Date.now() + 6000 }));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        await act(async () => late({ hit: "gnat", cleared: 1, gnatsLeft: 2, energy: 4, hp: 600, maxHp: 600 }));
        api.state.mockImplementation(async () => bobs(null));
        await tick(6500);
        expect(toast()).toBe(FADED);
      });

      it("says nothing when an ally hit the other twin in time", async () => {
        await hitLeft();
        api.state.mockImplementation(async () => twins(null, 12));
        await tick(6500);
        expect(countdown()).toBeNull();
        expect(toast()).toBe("");
      });

      it("ends the countdown without a word when the player's own second hit lands both", async () => {
        await hitLeft();
        api.attack.mockResolvedValueOnce({ hit: "boss", damage: 24, weak: true, paired: { by: "ann", damage: 12, hits: 1 }, killed: false, phaseShift: false, gnatsSpawned: 0, waspArrived: false, energy: 3, hp: 576, maxHp: 600 });
        api.state.mockImplementation(async () => twins(null, 24));
        await tick(1000);
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        expect(api.attack).toHaveBeenLastCalledWith("ink", 1);
        expect(countdown()).toBeNull();
        await tick(6500);
        expect(toast()).toBe("");
      });

      it("lets an ally's hit run out quietly, without asking the server for it", async () => {
        answer(twins({ side: 0, by: "bob", until: Date.now() + 5000 }));
        render(<RaidsteadGame />);
        await ready();
        expect(countdown()).toBe("raidstead.boss.twin-right");
        const asked = api.state.mock.calls.length;
        await tick(6500);
        expect(countdown()).toBeNull();
        expect(toast()).toBe("");
        expect(api.state.mock.calls.length).toBe(asked);
      });

      it("does not call a hit faded that landed before the page read the state again", async () => {
        answer(twins(null, 24));
        render(<RaidsteadGame />);
        await ready();
        api.attack.mockResolvedValueOnce({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 });
        // bob landed it at once, and cat's hit already waits on the twin ann hit
        answer(twins({ side: 0, by: "cat", until: Date.now() + 6000 }, 36));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        api.state.mockImplementation(async () => twins(null, 36));
        await tick(6500);
        expect(toast()).toBe("");
      });

      it("knows a first hit of the week that faded from one that landed", async () => {
        const unlisted = twins(null);
        Object.assign(unlisted.alliance, { raiders: [] });
        for (const [damage, line] of [[0, FADED], [12, ""]] as const) {
          answer(unlisted);
          const view = render(<RaidsteadGame />);
          await ready();
          api.attack.mockResolvedValueOnce({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 });
          answer(twins({ side: 0, by: "ann", until: Date.now() + 6000 }, damage));
          await act(async () => {
            fireEvent.click(attackButton("ink"));
          });
          api.state.mockImplementation(async () => twins(null, damage));
          await tick(6500);
          expect(toast()).toBe(line);
          view.unmount();
        }
      });

      it("counts down and aims at the other twin from the hit's own answer, before any state", async () => {
        answer(twins(null));
        render(<RaidsteadGame />);
        await ready();
        api.state.mockImplementation(() => new Promise(() => undefined));
        api.attack.mockResolvedValue({ hit: "echo", side: 1, energy: 4, hp: 600, maxHp: 600 });
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        expect(countdown()).toBe("raidstead.boss.twin-left");
        expect(shown("raidstead.boss.twin-left")).toEqual({ s: 6 });
        for (let tap = 0; tap < 2; tap++) {
          await tick(500);
          await act(async () => {
            fireEvent.click(attackButton("ink"));
          });
          expect(api.attack).toHaveBeenLastCalledWith("ink", 0);
        }
      });

      it("counts a slow answer's way as part of the 6 seconds", async () => {
        answer(twins(null));
        render(<RaidsteadGame />);
        await ready();
        let hit!: (r: unknown) => void;
        api.attack.mockReturnValueOnce(new Promise((r) => (hit = r)));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        api.state.mockImplementation(() => new Promise(() => undefined));
        await tick(4000);
        await act(async () => hit({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 }));
        expect(shown("raidstead.boss.twin-right")).toEqual({ s: 2 });
      });

      it("takes nothing from an answer to a session that has ended", async () => {
        answer(twins(null));
        render(<RaidsteadGame />);
        await ready();
        let late!: (r: unknown) => void;
        api.attack.mockReturnValueOnce(new Promise((r) => (late = r)));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        box.stored = { account: "ann", token: "rs1_new", expiresAt: expiry() };
        api.state.mockImplementation(async () => twins({ side: 0, by: "bob", until: Date.now() + 6000 }));
        await act(async () => late({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 }));
        const asked = api.state.mock.calls.length;
        api.state.mockImplementation(async () => twins(null));
        await tick(6500);
        expect(api.state.mock.calls.length).toBe(asked);     // no wait of its own to ask about
        expect(toast()).not.toBe(FADED);
      });

      it("keeps following the hit when a state asked before its answer comes after it", async () => {
        answer(twins(null));
        render(<RaidsteadGame />);
        await ready();
        await tick(19_700);
        let hit!: (r: unknown) => void, stale!: (s: unknown) => void, fresh!: (s: unknown) => void;
        api.attack.mockReturnValueOnce(new Promise((r) => (hit = r)));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        const asked = api.state.mock.calls.length;
        api.state.mockReturnValueOnce(new Promise((r) => (stale = r))).mockReturnValueOnce(new Promise((r) => (fresh = r)));
        await tick(600);
        expect(api.state.mock.calls.length).toBe(asked + 1); // the regular ask, before the hit's answer
        const before = twins(null), until = Date.now() + 6000;
        await act(async () => hit({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 }));
        await act(async () => stale(before));
        expect(countdown()).toBe("raidstead.boss.twin-right");
        await act(async () => fresh(twins({ side: 0, by: "ann", until })));
        api.state.mockImplementation(async () => twins(null));
        await tick(6500);
        expect(toast()).toBe(FADED);
      });

      it("ends the countdown with the answer that lands both, though the next ask fails", async () => {
        await hitLeft();
        expect(countdown()).toBe("raidstead.boss.twin-right");
        api.state.mockRejectedValue(new Error("offline"));
        api.attack.mockResolvedValueOnce({ hit: "boss", damage: 24, weak: true, paired: { by: "ann", damage: 12, hits: 1 }, killed: false, phaseShift: false, gnatsSpawned: 0, waspArrived: false, energy: 3, hp: 576, maxHp: 600 });
        await tick(1000);
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        expect(countdown()).toBeNull();
      });

      it("does not bring a finished countdown back to stay when an answer comes late", async () => {
        const start = Date.now(), until = start + 19_000;
        answer(twins({ side: 0, by: "bob", until }));
        render(<RaidsteadGame />);
        await ready();
        api.state.mockImplementation(async () => {
          const s = twins({ side: 0, by: "bob", until });
          Object.assign(s, { now: until - 1500 });           // read just before its end, answered after it
          return s;
        });
        const asked = api.state.mock.calls.length;
        await tick(19_500);
        expect(countdown()).toBeNull();
        await tick(1000);                                    // the regular ask
        expect(api.state.mock.calls.length).toBe(asked + 1);
        await tick(3000);
        expect(countdown()).toBeNull();
      });

      it("stops asking after three failed asks and leaves the rest to the regular one", async () => {
        await hitLeft();
        const asked = api.state.mock.calls.length;
        api.state.mockRejectedValue(new Error("offline"));
        await tick(15_000);
        expect(api.state.mock.calls.length).toBe(asked + 3);
        expect(countdown()).toBeNull();
        api.state.mockImplementation(async () => twins(null));
        await tick(6000);
        expect(toast()).toBe(FADED);
      });

      it("still tells of a faded hit when the next tap was refused", async () => {
        answer(twins(null));
        render(<RaidsteadGame />);
        await ready();
        let late!: (r: unknown) => void;
        api.attack.mockReturnValueOnce(new Promise((r) => (late = r)));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        await tick(500);
        api.attack.mockRejectedValueOnce(new Error("too fast"));
        answer(twins({ side: 0, by: "ann", until: Date.now() + 5500 }));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        await act(async () => late({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 }));
        api.state.mockImplementation(async () => twins(null));
        await tick(6500);
        expect(toast()).toBe(FADED);
      });

      it("asks at the end of the wait by the server's clock", async () => {
        const ahead = (echo: { side: 0 | 1; by: string; until: number } | null) => {
          const s = twins(echo);
          Object.assign(s, { now: Date.now() + 60_000 });
          return s;
        };
        answer(ahead(null));
        render(<RaidsteadGame />);
        await ready();
        api.attack.mockResolvedValueOnce({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 });
        answer(ahead({ side: 0, by: "ann", until: Date.now() + 66_000 }));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        const asked = api.state.mock.calls.length;
        api.state.mockImplementation(async () => ahead(null));
        await tick(5500);
        expect(api.state.mock.calls.length).toBe(asked);
        await tick(1000);
        expect(api.state.mock.calls.length).toBe(asked + 1);
        expect(toast()).toBe(FADED);
      });

      it("stops with the page", async () => {
        answer(twins(null));
        const view = render(<RaidsteadGame />);
        await ready();
        api.attack.mockResolvedValueOnce({ hit: "echo", side: 0, energy: 4, hp: 600, maxHp: 600 });
        answer(twins({ side: 0, by: "ann", until: Date.now() + 6000 }));
        await act(async () => {
          fireEvent.click(attackButton("ink"));
        });
        view.unmount();
        const asked = api.state.mock.calls.length;
        await tick(10_000);
        expect(api.state.mock.calls.length).toBe(asked);
      });

      it("is shown over the raid, not over the town", async () => {
        await hitLeft();
        fireEvent.click(screen.getByRole("button", { name: "raidstead.actions.town" }));
        expect(countdown()).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "raidstead.actions.raid" }));
        expect(countdown()).toBe("raidstead.boss.twin-right");
      });

      it("shows no countdown for a pest that is gone or is not the twins", async () => {
        const until = Date.now() + 5000;
        answer(twins({ side: 0, by: "bob", until }, 0, { alive: false, killed: true }));
        const view = render(<RaidsteadGame />);
        await ready();
        expect(countdown()).toBeNull();
        view.unmount();
        answer(twins({ side: 0, by: "bob", until }, 0, { kind: "slug" }));
        render(<RaidsteadGame />);
        await ready();
        expect(countdown()).toBeNull();
      });
    });

    it("lets an attack through right after a scout, before the state has been asked again", async () => {
      const wasp = state();
      wasp.alliance.boss.waspHp = 3;
      Object.assign(wasp.member, { scoutFree: true });
      api.state.mockResolvedValue(wasp);
      render(<RaidsteadGame />);
      await ready();
      api.scout.mockResolvedValueOnce({ weakness: "ink", scoutsLeft: 0 });
      api.state.mockReturnValueOnce(new Promise(() => undefined));   // the ask after the scout is still on its way
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.scout raidstead.actions.scout-wasp/ }));
      });
      api.attack.mockResolvedValueOnce({ hit: "wasp", dodged: false, waspHp: 2, energy: 4, hp: 600, maxHp: 600 });
      await act(async () => {
        fireEvent.click(attackButton("ink"));
      });
      expect(api.attack).toHaveBeenCalledWith("ink", 0);
    });

    it("does not forget a scout when an ask from before it answers afterwards", async () => {
      const wasp = state();
      wasp.alliance.boss.waspHp = 3;
      Object.assign(wasp.member, { scoutFree: true });
      api.state.mockResolvedValue(wasp);
      render(<RaidsteadGame />);
      await ready();
      let late!: (s: unknown) => void;
      api.state.mockReturnValueOnce(new Promise((r) => (late = r)));
      await tick(20_500);                      // a regular ask is on its way
      api.scout.mockResolvedValueOnce({ weakness: "ink", scoutsLeft: 0 });
      api.state.mockReturnValueOnce(new Promise(() => undefined));   // so is the ask after the scout
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.scout raidstead.actions.scout-wasp/ }));
      });
      await act(async () => {
        late(structuredClone(wasp));           // from before the scout: it still says "not scouted"
      });
      api.attack.mockResolvedValueOnce({ hit: "wasp", dodged: false, waspHp: 2, energy: 4, hp: 600, maxHp: 600 });
      await act(async () => {
        fireEvent.click(attackButton("ink"));
      });
      expect(api.attack).toHaveBeenCalledWith("ink", 0);
    });

    it("goes for the other twin by its own clock when the server does not send one", async () => {
      const twins = state();
      Object.assign(twins.alliance.boss, { kind: "twins", echo: { side: 0, by: "bob", until: Date.now() + 5000 } });
      api.state.mockResolvedValue(twins);
      api.attack.mockResolvedValue({ hit: "echo", side: 1, energy: 4, hp: 600, maxHp: 600 });
      render(<RaidsteadGame />);
      await ready();
      await act(async () => {
        fireEvent.click(attackButton("ink"));
      });
      expect(api.attack).toHaveBeenLastCalledWith("ink", 1);
    });

    it("says a pest that is gone without being chased off got away", async () => {
      const gone = state();
      Object.assign(gone.alliance.boss, { alive: false, killed: false });
      api.state.mockResolvedValue(gone);
      render(<RaidsteadGame />);
      await ready();
      expect(screen.getByText("raidstead.boss.escaped")).toBeTruthy();
      expect(screen.queryByText("raidstead.boss.chased")).toBeNull();
    });
  });

  describe("Points are never taken for nothing", () => {
    const rallyButton = () => screen.findByRole("button", { name: /raidstead.actions.rally/ }) as Promise<HTMLButtonElement>;
    const openChest = async () => {
      await rallyButton();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.quests/ }));
      });
      return screen.getByRole("button", { name: "raidstead.quests.donate" }) as HTMLButtonElement;
    };

    beforeEach(() => asUser("ann"));

    it("offers no rally without room for all of its energy", async () => {
      const full = state();
      full.member.energy = 11;
      api.state.mockResolvedValue(full);
      render(<RaidsteadGame />);
      const rally = await rallyButton();
      expect(rally.disabled).toBe(true);
      expect(rally.textContent).toContain("raidstead.actions.rally-full");
    });

    it("offers a rally with exactly enough room", async () => {
      const room = state();
      room.member.energy = 10;
      api.state.mockResolvedValue(room);
      render(<RaidsteadGame />);
      const rally = await rallyButton();
      expect(rally.disabled).toBe(false);
      expect(rally.textContent).toContain("raidstead.actions.rally-cost");
    });

    it("offers no rally once the week's pest is gone, from the button or the Herald's card", async () => {
      const gone = state();
      gone.alliance.boss.alive = false;
      api.state.mockResolvedValue(gone);
      render(<RaidsteadGame />);
      const rally = await rallyButton();
      expect(rally.disabled).toBe(true);
      expect(rally.textContent).toContain("raidstead.actions.rally-no-boss");
      const group = screen.getByRole("group", { name: "raidstead.hero-card.group" });
      await act(async () => {
        fireEvent.click(within(group).getAllByRole("button", { name: "raidstead.hero-card.about" })[3]);
      });
      expect(screen.getByText("raidstead.hero-card.rally-no-boss")).toBeTruthy();
      const fromCard = screen.getByRole("button", { name: /raidstead.actions.rally · raidstead.actions.rally-cost/ });
      expect((fromCard as HTMLButtonElement).disabled).toBe(true);
    });

    it("takes a chest gift while the pest is gone: it is kept for the next one", async () => {
      const gone = state();
      gone.alliance.boss.alive = false;
      api.state.mockResolvedValue(gone);
      render(<RaidsteadGame />);
      const donate = await openChest();
      expect(donate.disabled).toBe(false);
      api.chest.mockResolvedValueOnce({ applied: { chest: 0, filled: true, buffUntil: null, kept: true }, balance: 300 });
      await act(async () => {
        fireEvent.click(donate);
      });
      await waitFor(() => expect(screen.getByText("raidstead.toast.chest-kept")).toBeTruthy());
    });

    it("closes the chest while it pays out, while a full one is kept, and after the season's last pest", async () => {
      const active = state();
      Object.assign(active.alliance, { buffToday: true, buffUntil: Date.now() + 3_600_000 });
      api.state.mockResolvedValue(active);
      const first = render(<RaidsteadGame />);
      expect((await openChest()).disabled).toBe(true);
      expect(screen.getByText("raidstead.quests.chest-active-until")).toBeTruthy();
      first.unmount();

      const kept = state();
      Object.assign(kept.alliance, { buffKept: true });
      api.state.mockResolvedValue(kept);
      const second = render(<RaidsteadGame />);
      expect((await openChest()).disabled).toBe(true);
      expect(screen.getByText("raidstead.quests.chest-kept")).toBeTruthy();
      second.unmount();

      const last = state();
      last.alliance.week = 4;
      last.alliance.boss.alive = false;
      localStorage.setItem("ecency_raidstead_seen_week", JSON.stringify("1-4"));
      api.state.mockResolvedValue(last);
      render(<RaidsteadGame />);
      expect((await openChest()).disabled).toBe(true);
      expect(screen.getByText("raidstead.quests.chest-closed")).toBeTruthy();
    });

    it("says what a gift does when no pest is in town, shows a kept chest as full and closes it while the season rests", async () => {
      const gone = state();
      gone.alliance.boss.alive = false;
      gone.alliance.chest = 250;
      api.state.mockResolvedValue(gone);
      const first = render(<RaidsteadGame />);
      await openChest();
      expect(screen.getByText("raidstead.quests.chest-desc-kept")).toBeTruthy();
      expect(screen.queryByText("raidstead.quests.chest-desc")).toBeNull();
      expect(shown("raidstead.quests.chest-bar")).toEqual({ n: (250).toLocaleString() });
      // hours an earlier chest had left are told on the card, only when there are some
      expect(screen.queryByText("raidstead.quests.chest-saved")).toBeNull();
      first.unmount();

      const saved = state();
      Object.assign(saved.alliance, { buffLeft: 10 * 3_600_000 - 1 });
      saved.alliance.boss.alive = false;
      api.state.mockResolvedValue(saved);
      const withHours = render(<RaidsteadGame />);
      expect((await openChest()).disabled).toBe(false);       // a gift is still taken
      expect(screen.getByText("raidstead.quests.chest-saved")).toBeTruthy();
      expect(shown("raidstead.quests.chest-saved")).toEqual({ n: 10 });
      withHours.unmount();

      // no pest is left this season for the hours to wait for: nothing is promised
      const over = state();
      Object.assign(over.alliance, { buffLeft: 10 * 3_600_000, week: 4 });
      over.alliance.boss.alive = false;
      localStorage.setItem("ecency_raidstead_seen_week", JSON.stringify("1-4"));
      api.state.mockResolvedValue(over);
      const afterLast = render(<RaidsteadGame />);
      await openChest();
      expect(screen.getByText("raidstead.quests.chest-closed")).toBeTruthy();
      expect(screen.queryByText("raidstead.quests.chest-saved")).toBeNull();
      afterLast.unmount();
      localStorage.setItem("ecency_raidstead_seen_week", JSON.stringify("1-1"));

      const kept = state();
      Object.assign(kept.alliance, { buffKept: true, chest: 0 });
      api.state.mockResolvedValue(kept);
      const second = render(<RaidsteadGame />);
      await openChest();
      // the server has put the 1,000 aside: the card must not read "full" over "0 / 1,000"
      expect(shown("raidstead.quests.chest-bar")).toEqual({ n: (1000).toLocaleString() });
      second.unmount();

      const resting = state();
      resting.calendar = { ...resting.calendar, resting: true, day: 29 };
      resting.alliance.boss.alive = false;
      resting.alliance.buffLeft = 3_600_000;
      api.state.mockResolvedValue(resting);
      render(<RaidsteadGame />);
      expect((await openChest()).disabled).toBe(true);
      expect(screen.getByText("raidstead.quests.chest-resting")).toBeTruthy();
      expect(screen.queryByText("raidstead.quests.chest-saved")).toBeNull();
    });

    it.each(["points_unavailable", "unavailable"])(
      "drops a spend's key when games-api itself says Points could not be reached (%s)",
      async (code) => {
        render(<RaidsteadGame />);
        const rally = await rallyButton();
        api.rally.mockRejectedValueOnce({ status: 503, code, message: "x" });
        await act(async () => {
          fireEvent.click(rally);
        });
        await waitFor(() => expect(api.rally).toHaveBeenCalledTimes(1));
        api.rally.mockResolvedValueOnce({ applied: { energy: 10 }, balance: 400 });
        await waitFor(() => expect(rally.disabled).toBe(false));
        await act(async () => {
          fireEvent.click(rally);
        });
        await waitFor(() => expect(api.rally).toHaveBeenCalledTimes(2));
        // that key was given back (or never charged) and is used up: the next tap is a new spend
        expect(api.rally.mock.calls[1][0]).not.toBe(api.rally.mock.calls[0][0]);
      }
    );
  });

  describe("before the first season", () => {
    const soon = (ms: number) => ({ season: 0, day: 0, week: 0, resting: true, startsAt: new Date(Date.now() + ms).toISOString(), nextDayAt: "" });
    const region = () => screen.queryByRole("region", { name: "raidstead.season.countdown-title" });
    const signInButton = () => screen.queryByRole("button", { name: /raidstead.signin.play-as/ });
    const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      // no spread: the ask at zero goes out at once, retries every 5s
      vi.spyOn(Math, "random").mockReturnValue(0);
      box.stored = null;
      asUser("ann");
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.mocked(Math.random).mockRestore();
    });

    it("counts down without asking anyone to sign in, and never flashes the sign-in first", async () => {
      let answer!: (c: unknown) => void;
      api.calendar.mockReturnValue(new Promise((r) => (answer = r)));
      render(<RaidsteadGame />);
      await tick(50);
      // the calendar has not answered yet: no sign-in sheet in the meantime
      expect(signInButton()).toBeNull();

      await act(async () => answer(soon(3 * 86_400_000 + 5 * 3_600_000)));
      await tick(50);
      expect(within(region()!).getByRole("timer").textContent).toMatch(/^03 raidstead.season.countdown-days(04|05) raidstead.season.countdown-hours/);
      expect(signInButton()).toBeNull();
      expect(api.state).not.toHaveBeenCalled();
    });

    it("opens the field guide from the countdown, with no game state yet", async () => {
      api.calendar.mockResolvedValue(soon(3 * 86_400_000));
      render(<RaidsteadGame />);
      await tick(50);
      fireEvent.click(within(region()!).getByRole("button", { name: "raidstead.guide.open" }));
      const guide = screen.getByRole("dialog", { name: "raidstead.guide.title" });
      expect(within(guide).getByText("raidstead.guide.ready-title")).toBeTruthy();
      expect(api.state).not.toHaveBeenCalled();
      fireEvent.click(within(guide).getByRole("button", { name: "raidstead.guide.close-preseason" }));
      expect(screen.queryByRole("dialog", { name: "raidstead.guide.title" })).toBeNull();
    });

    it("opens the season when the countdown ends and the server agrees", async () => {
      api.calendar.mockResolvedValueOnce(soon(1200)).mockResolvedValueOnce(soon(-1)).mockResolvedValue(state().calendar);
      render(<RaidsteadGame />);
      await tick(50);
      expect(region()).not.toBeNull();

      await tick(2100); // zero (the clock ticks once a second): the server still says "not yet"
      expect(region()).not.toBeNull();
      await tick(5100); // it asks again and the season is open
      expect(region()).toBeNull();
      expect(signInButton()).not.toBeNull();
      // the re-checks ask past any cached copy
      expect(api.calendar.mock.calls.slice(1).every(([fresh]) => fresh === true)).toBe(true);
    });

    it("a guide open when the season opens closes with the countdown, and stays closed once the game loads", async () => {
      box.stored = { account: "ann", token: "rs1_ann", expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
      api.calendar.mockResolvedValueOnce(soon(1200)).mockResolvedValue(state().calendar);
      render(<RaidsteadGame />);
      await tick(50);
      fireEvent.click(within(region()!).getByRole("button", { name: "raidstead.guide.open" }));
      expect(screen.queryByRole("dialog", { name: "raidstead.guide.title" })).not.toBeNull();

      await tick(2100); // zero, and the server agrees: the game boots with the stored session
      await waitFor(() => expect(api.state).toHaveBeenCalled());
      await tick(50);
      expect(region()).toBeNull();
      expect(screen.queryByRole("dialog", { name: "raidstead.guide.title" })).toBeNull();
    });

    it("counts down to a new start when the season was moved later", async () => {
      api.calendar.mockResolvedValueOnce(soon(1200)).mockResolvedValueOnce(soon(2 * 86_400_000 + 3_600_000));
      render(<RaidsteadGame />);
      await tick(2100);
      await tick(50);
      expect(within(region()!).getByRole("timer").textContent).toMatch(/^02 raidstead.season.countdown-days/);
      await tick(10_000);
      expect(api.calendar).toHaveBeenCalledTimes(2);
    });

    it("stops asking once the page is gone, even with an answer still on its way", async () => {
      let late!: (c: unknown) => void;
      api.calendar.mockResolvedValueOnce(soon(1200)).mockReturnValueOnce(new Promise((r) => (late = r))).mockResolvedValue(soon(-1));
      const { unmount } = render(<RaidsteadGame />);
      await tick(2100); // zero
      await tick(10); // the re-check goes out and is in flight
      expect(api.calendar).toHaveBeenCalledTimes(2);
      unmount();
      await act(async () => late(soon(-1))); // "not yet" arrives after the page closed
      await tick(30_000);
      expect(api.calendar).toHaveBeenCalledTimes(2);
    });

    it("falls back to the usual flow when the calendar cannot be reached", async () => {
      api.calendar.mockRejectedValue(new Error("offline"));
      render(<RaidsteadGame />);
      await tick(50);
      expect(signInButton()).not.toBeNull();
      expect(region()).toBeNull();
    });

    it("ignores a calendar that answers after the page has moved on", async () => {
      let late!: (c: unknown) => void;
      api.calendar.mockReturnValue(new Promise((r) => (late = r)));
      render(<RaidsteadGame />);
      await tick(4100); // the deadline passed: the usual sign-in shows
      expect(signInButton()).not.toBeNull();
      await act(async () => late(soon(3 * 86_400_000)));
      await tick(50);
      expect(region()).toBeNull();
      expect(signInButton()).not.toBeNull();
    });

    it("falls back to the usual flow when the server keeps failing at zero", async () => {
      api.calendar.mockResolvedValueOnce(soon(1200)).mockRejectedValue(new Error("offline"));
      render(<RaidsteadGame />);
      await tick(2100); // zero: the first ask fails
      await tick(5100); // the second
      expect(region()).not.toBeNull();
      await tick(5100); // the third: stop waiting
      expect(region()).toBeNull();
      expect(signInButton()).not.toBeNull();
    });

    it("counts down by the server's clock when the device clock is off", async () => {
      // this device runs a day behind the server
      const serverNow = Date.now() + 86_400_000;
      api.calendar.mockResolvedValue({ ...soon(0), startsAt: new Date(serverNow + 2 * 3_600_000).toISOString(), now: serverNow });
      render(<RaidsteadGame />);
      await tick(1100);
      expect(within(region()!).getByRole("timer").textContent).toMatch(/^00 raidstead.season.countdown-days(01|02) raidstead.season.countdown-hours/);
    });

    it("asks once per round at zero, even while the server clock keeps correcting it", async () => {
      api.calendar.mockResolvedValueOnce(soon(1200));
      // "not yet", each answer with a slightly different server clock
      api.calendar.mockImplementation(async () => ({ ...soon(-1), now: Date.now() - 400 }));
      render(<RaidsteadGame />);
      await tick(2100);
      await tick(10);
      for (let i = 0; i < 6; i++) await tick(5000);
      // the first answer, the ask at zero, then one ask per 5s round
      expect(api.calendar.mock.calls.length).toBeLessThanOrEqual(8);
      expect(region()).not.toBeNull();
    });

    it("trusts a first answer's clock only when the device is off by more than a minute", async () => {
      // the cached answer's clock is 50s old: this device is right, so it opens on its own time
      api.calendar.mockResolvedValueOnce({ ...soon(90_000), now: Date.now() - 50_000 });
      render(<RaidsteadGame />);
      await tick(1100);
      expect(within(region()!).getByRole("timer").textContent).toMatch(/^00 raidstead.season.countdown-days00 raidstead.season.countdown-hours01 raidstead.season.countdown-minutes2\d/);
    });

    it("counts the last seconds again when this device runs a few seconds fast", async () => {
      const startsAt = new Date(Date.now() + 1200).toISOString();
      api.calendar
        .mockResolvedValueOnce({ ...soon(0), startsAt })
        // at this device's zero the server is 3s behind it: same start, not yet
        .mockImplementationOnce(async () => ({ ...soon(0), startsAt, now: Date.now() - 3000 }))
        .mockResolvedValue(state().calendar);
      render(<RaidsteadGame />);
      await tick(2100);
      await tick(10);
      expect(api.calendar).toHaveBeenCalledTimes(2);
      expect(region()).not.toBeNull();
      // it counts down the server's remaining seconds, then asks again and opens
      await tick(4000);
      await tick(10);
      expect(api.calendar).toHaveBeenCalledTimes(3);
      expect(region()).toBeNull();
      expect(signInButton()).not.toBeNull();
    });

    it("keeps a single chain of checks when a small correction restarts the last second", async () => {
      const startsAt = new Date(Date.now() + 1200).toISOString();
      api.calendar
        .mockResolvedValueOnce({ ...soon(0), startsAt })
        // the server is 1.5s behind: under a second to go by its clock, so the check retries in 5s
        .mockImplementation(async () => ({ ...soon(0), startsAt, now: Date.now() - 1500 }));
      render(<RaidsteadGame />);
      await tick(2100);
      await tick(10);
      expect(api.calendar).toHaveBeenCalledTimes(2);
      // the corrected countdown reaches zero again before the retry: no second chain
      await tick(1500);
      expect(api.calendar).toHaveBeenCalledTimes(2);
      await tick(4000);
      expect(api.calendar).toHaveBeenCalledTimes(3);
    });

    it("counts again even when the server leaves out its clock", async () => {
      const startsAt = new Date(Date.now() + 1200).toISOString();
      // an older server: no clock in the answer, and this device's clock is the only one
      api.calendar.mockResolvedValueOnce({ ...soon(0), startsAt }).mockImplementationOnce(async () => {
        vi.setSystemTime(Date.now() - 3000); // the device clock is set back meanwhile
        return { ...soon(0), startsAt };
      }).mockResolvedValue(state().calendar);
      render(<RaidsteadGame />);
      await tick(2100);
      await tick(10);
      expect(api.calendar).toHaveBeenCalledTimes(2);
      await tick(4000);
      await tick(10);
      expect(api.calendar).toHaveBeenCalledTimes(3);
      expect(region()).toBeNull();
    });

    it("falls back when the calendar never answers", async () => {
      api.calendar.mockReturnValue(new Promise(() => undefined));
      render(<RaidsteadGame />);
      await tick(4100);
      expect(signInButton()).not.toBeNull();
    });
  });

  it("names the attack buttons by what they do", async () => {
    asUser("ann");
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    const attacks = document.querySelectorAll(".rs-atk");
    expect(attacks).toHaveLength(3);
    expect(
      ["ink", "signal", "forge"].map(
        (type) => screen.getByRole("button", { name: `raidstead.actions.attack-${type}` }).className
      )
    ).toEqual(["rs-atk", "rs-atk", "rs-atk"]);
  });

  it("titles a hero's card by the attack it makes", async () => {
    asUser("ann");
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    const onTap = vi.mocked(createScene).mock.calls.at(-1)![1]!.onTap!;
    await act(async () => {
      onTap({ kind: "hero", hero: "scribe" });
    });
    const card = screen.getByRole("dialog");
    expect(card.querySelector("small")!.textContent).toBe("raidstead.hero-card.attack");
    expect(shown("raidstead.hero-card.attack")).toEqual({ type: "raidstead.types.ink" });
  });

  describe("build card", () => {
    const withTown = (mats: number, attackDays: number) => {
      const s = state();
      s.alliance.mats = mats;
      s.member.attackDays = attackDays;
      api.state.mockResolvedValue(s);
    };
    const card = () => screen.queryByRole("button", { name: "raidstead.build-nudge.text" });

    it("shows the town's materials when something can be built, and opens the Town", async () => {
      // a Hall at stage 0 costs 40
      withTown(60, 1);
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(card()).toBeTruthy();
      // with the actions, off the field where the boss, the wasp and the heroes are tapped
      expect(card()!.closest(".rs-actions")).toBeTruthy();
      expect(card()!.closest(".rs-slot")).toBeNull();
      expect(shown("raidstead.build-nudge.text")).toEqual({ n: 60 });
      await act(async () => {
        fireEvent.click(card()!);
      });
      expect(
        screen.getByRole("button", { name: "raidstead.actions.town" }).getAttribute("aria-pressed")
      ).toBe("true");
      expect(card()).toBeNull();
    });

    it("is not there when nothing is affordable", async () => {
      withTown(20, 1);
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(card()).toBeNull();
    });

    it("is not there for a member who has not raided this season", async () => {
      withTown(60, 0);
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(card()).toBeNull();
    });

    it("comes back once materials grow past a low point nothing could be built at", async () => {
      // the Hall is up, so a tower (30) may be built
      const at = (mats: number) => {
        const s = state();
        s.alliance.mats = mats;
        s.alliance.town = { ...s.alliance.town, hall: 1 };
        s.member.attackDays = 1;
        return s;
      };
      const next = async (mats: number) => {
        api.state.mockResolvedValue(at(mats));
        const asked = api.state.mock.calls.length;
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.quests/ }));
        });
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /raidstead.quests.claim/ }));
        });
        await waitFor(() => expect(api.state.mock.calls.length).toBeGreaterThan(asked));
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: "g.close" }));
        });
      };
      api.state.mockResolvedValue(at(60));
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "raidstead.build-nudge.dismiss" }));
      });
      expect(card()).toBeNull();
      await next(20);
      expect(card()).toBeNull();
      await next(40);
      await waitFor(() => expect(card()).toBeTruthy());
    });

    it("goes away when dismissed, even with storage blocked", async () => {
      withTown(60, 1);
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("blocked");
      });
      try {
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: "raidstead.build-nudge.dismiss" }));
        });
        expect(card()).toBeNull();
      } finally {
        setItem.mockRestore();
      }
    });
  });

  it("on day 1 says to scout first", async () => {
    const s = state();
    s.calendar.day = 1;
    api.state.mockResolvedValue(s);
    asUser("ann");
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    await waitFor(() =>
      expect(document.querySelector(".rs-toast")!.textContent).toBe("raidstead.toast.day-one")
    );
  });

  describe("day 1 greeting", () => {
    const greetings = () =>
      vi.mocked(i18next.t).mock.calls.filter(([k]) => k === "raidstead.toast.day-one").length;
    const toast = () => document.querySelector(".rs-toast")!.textContent;
    const dayOne = (resting = false) => {
      const s = state();
      s.calendar = { ...s.calendar, day: 1, resting };
      api.state.mockResolvedValue(s);
    };

    it("waits for the week card to close", async () => {
      dayOne();
      localStorage.removeItem("ecency_raidstead_seen_week");
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      await screen.findByRole("dialog");
      expect(toast()).toBe("");
      expect(greetings()).toBe(0);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "g.close" }));
      });
      await waitFor(() => expect(toast()).toBe("raidstead.toast.day-one"));
    });

    it("waits for the town news card to close", async () => {
      const s = state();
      s.calendar = { ...s.calendar, day: 1 };
      Object.assign(s.alliance, {
        notes: [{ seq: 1, day: 1, kind: "copied", n: 45, text: "x" }]
      });
      api.state.mockImplementation(async () => structuredClone(s));
      localStorage.setItem("ecency_raidstead_news", JSON.stringify({ "1:hive-123456:ann": 0 }));
      asUser("ann");
      render(<RaidsteadGame />);
      const card = await screen.findByRole("dialog", { name: "raidstead.news.away" });
      expect(toast()).toBe("");
      expect(greetings()).toBe(0);
      await act(async () => {
        fireEvent.click(within(card).getByRole("button", { name: "raidstead.news.ok" }));
      });
      await waitFor(() => expect(toast()).toBe("raidstead.toast.day-one"));
      expect(greetings()).toBe(1);
    });

    it("greets once, however often the state is asked", async () => {
      dayOne();
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      await waitFor(() => expect(greetings()).toBe(1));
      const asked = api.state.mock.calls.length;
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.quests/ }));
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.quests.claim/ }));
      });
      await waitFor(() => expect(api.state.mock.calls.length).toBeGreaterThan(asked));
      expect(greetings()).toBe(1);
    });

    it("says nothing on a resting day 1", async () => {
      dayOne(true);
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.quests/ });
      expect(greetings()).toBe(0);
    });
  });

  it("says nothing on arrival after day 1", async () => {
    asUser("ann");
    render(<RaidsteadGame />);
    await screen.findByRole("button", { name: /raidstead.actions.rally/ });
    expect(document.querySelector(".rs-toast")!.textContent).toBe("");
  });

  describe("alliance picker", () => {
    const noAlliance = () =>
      api.state.mockResolvedValue({ ...state(), alliance: null, member: null });
    const options = async () => {
      const dialog = await screen.findByRole("dialog", { name: "raidstead.alliance.pick-title" });
      await within(dialog).findAllByRole("button", { name: /raidstead.alliance.join/ });
      return within(dialog).getAllByRole("listitem");
    };

    it("lists who plays where, busiest first, and invites a first player", async () => {
      noAlliance();
      api.communities.mockResolvedValueOnce({
        communities: [
          { name: "hive-a", title: "A", players: 0, lastSeason: 12 },
          { name: "hive-c", title: "C", players: 0, lastSeason: 0 },
          { name: "hive-b", title: "B", players: 4, lastSeason: 0 }
        ]
      } as never);
      asUser("ann");
      render(<RaidsteadGame />);
      const items = await options();
      expect(items.map((li) => li.querySelector("b")!.textContent)).toEqual(["B", "A", "C"]);
      // the stand-in t shows keys: what each line says is read from its values
      const lines = vi.mocked(i18next.t).mock.calls;
      expect(lines).toContainEqual(["raidstead.alliance.players", { n: 4 }]);
      expect(lines).toContainEqual(["raidstead.alliance.last-season", { n: 12 }]);
      expect(
        lines.filter(([k]) => k === "raidstead.alliance.last-season").map(([, v]) => v)
      ).not.toContainEqual({ n: 0 });
      expect(items[1].textContent).toContain("raidstead.alliance.last-season");
      expect(items[0].textContent).not.toContain("raidstead.alliance.last-season");
      expect(items[2].textContent).toContain("raidstead.alliance.nobody");
      expect(items[2].textContent).not.toContain("raidstead.alliance.players");
      expect(items[0].textContent).not.toContain("raidstead.alliance.nobody");
    });

    it("keeps an older server's order, with no counts", async () => {
      noAlliance();
      api.communities.mockResolvedValueOnce({
        communities: [
          { name: "hive-z", title: "Zed" },
          { name: "hive-a", title: "Alpha" }
        ]
      });
      asUser("ann");
      render(<RaidsteadGame />);
      const items = await options();
      expect(items.map((li) => li.querySelector("b")!.textContent)).toEqual(["Zed", "Alpha"]);
      for (const li of items) {
        expect(li.textContent).not.toMatch(/alliance\.(players|last-season|nobody)/);
      }
    });
  });

  describe("leaderboard tabs", () => {
    const row = (community: string, league: string) => ({
      community,
      title: community.toUpperCase(),
      members: 3,
      kills: 1,
      damage: 10,
      league
    });
    const boards: Record<string, ReturnType<typeof row>[]> = {
      small: [row("hive-s1", "small")],
      medium: [row("hive-m1", "medium"), row("hive-123456", "medium")],
      large: [row("hive-l1", "large"), row("hive-l2", "large")]
    };
    const byLeague = async (o?: { league?: string }) => ({
      season: 1,
      alliances: o?.league ? boards[o.league] : Object.values(boards).flat()
    });
    const selected = () =>
      screen
        .getAllByRole("tab")
        .filter((tab) => tab.getAttribute("aria-selected") === "true")
        .map((tab) => tab.textContent);
    const ranks = () =>
      Array.from(document.querySelectorAll(".rs-rank li")).map(
        (li) => `${li.children[0].textContent} ${li.children[1].firstChild!.textContent!.trim()}`
      );

    it("opens on the player's own league, ranked from 1", async () => {
      api.leaderboard.mockImplementation(byLeague as never);
      asUser("ann");
      render(<RaidsteadGame />);
      fireEvent.click(await screen.findByRole("button", { name: /raidstead.actions.menu/ }));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.menu.leaderboard/ }));
      });
      await waitFor(() => expect(selected()).toEqual(["raidstead.profile.leagues.medium"]));
      await waitFor(() => expect(ranks()).toEqual(["1 HIVE-M1", "2 HIVE-123456"]));
      expect(api.leaderboard).toHaveBeenCalledWith(expect.objectContaining({ league: "medium" }));
    });

    it("asks the server for one league per tab", async () => {
      api.leaderboard.mockImplementation(byLeague as never);
      render(
        <LeaderboardSheet
          season={1}
          own="hive-123456"
          load={(league) => api.leaderboard({ league }).then((r) => r.alliances)}
          onClose={vi.fn()}
        />
      );
      await waitFor(() => expect(selected()).toEqual(["raidstead.profile.leagues.medium"]));
      await act(async () => {
        fireEvent.click(screen.getByRole("tab", { name: "raidstead.profile.leagues.large" }));
      });
      expect(api.leaderboard).toHaveBeenCalledWith({ league: "large" });
      await waitFor(() => expect(ranks()).toEqual(["1 HIVE-L1", "2 HIVE-L2"]));
      expect(selected()).toEqual(["raidstead.profile.leagues.large"]);
    });

    it("opens on Small with no alliance yet", async () => {
      api.leaderboard.mockImplementation(byLeague as never);
      render(
        <LeaderboardSheet
          season={1}
          load={(league) => api.leaderboard({ league }).then((r) => r.alliances)}
          onClose={vi.fn()}
        />
      );
      await waitFor(() => expect(ranks()).toEqual(["1 HIVE-S1"]));
      expect(selected()).toEqual(["raidstead.profile.leagues.small"]);
      expect(api.leaderboard).toHaveBeenCalledWith({ league: "small" });
    });

    it("opens on the league the state names, asking for that league only", async () => {
      api.leaderboard.mockImplementation(byLeague as never);
      const s = state();
      api.state.mockResolvedValue({
        ...s,
        alliance: { ...s.alliance, members: 8, league: "medium" }
      });
      asUser("ann");
      render(<RaidsteadGame />);
      fireEvent.click(await screen.findByRole("button", { name: /raidstead.actions.menu/ }));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.menu.leaderboard/ }));
      });
      await waitFor(() => expect(ranks()).toEqual(["1 HIVE-M1", "2 HIVE-123456"]));
      expect(selected()).toEqual(["raidstead.profile.leagues.medium"]);
      expect(api.leaderboard.mock.calls).toEqual([[{ league: "medium" }]]);
      await act(async () => {
        fireEvent.click(screen.getByRole("tab", { name: "raidstead.profile.leagues.large" }));
      });
      await waitFor(() => expect(ranks()).toEqual(["1 HIVE-L1", "2 HIVE-L2"]));
      expect(api.leaderboard.mock.calls).toEqual([[{ league: "medium" }], [{ league: "large" }]]);
    });

    it("asks once for a tab whose list is still on its way", async () => {
      const answers: Record<string, (rows: ReturnType<typeof row>[]) => void> = {};
      const load = vi.fn((league: string) =>
        league === "small"
          ? Promise.resolve(boards[league])
          : new Promise<ReturnType<typeof row>[]>((r) => (answers[league] = r))
      );
      render(<LeaderboardSheet season={1} league="small" load={load as never} onClose={vi.fn()} />);
      await waitFor(() => expect(ranks()).toEqual(["1 HIVE-S1"]));
      const tab = (name: string) => screen.getByRole("tab", { name: `raidstead.profile.leagues.${name}` });
      // medium and large both on their way; each click is its own render
      await act(async () => fireEvent.click(tab("medium")));
      await act(async () => fireEvent.click(tab("large")));
      // medium's answer lands while large is still open: the list changes, large is not asked again
      await act(async () => answers.medium(boards.medium));
      await act(async () => fireEvent.click(tab("small")));
      await act(async () => fireEvent.click(tab("large")));
      expect(load.mock.calls.filter(([l]) => l === "large")).toHaveLength(1);
      await act(async () => answers.large(boards.large));
      expect(ranks()).toEqual(["1 HIVE-L1", "2 HIVE-L2"]);
    });

    it("without a league from the server, opens on a league that failed to load, then finds the player's", async () => {
      const load = vi.fn(async (league: string) => {
        if (league === "medium" && load.mock.calls.filter(([l]) => l === "medium").length === 1)
          throw new Error("offline");
        return boards[league];
      });
      render(
        <LeaderboardSheet season={1} own="hive-123456" load={load as never} onClose={vi.fn()} />
      );
      await screen.findByText("raidstead.leaderboard.failed");
      expect(selected()).toEqual(["raidstead.profile.leagues.medium"]);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "g.try-again" }));
      });
      await waitFor(() => expect(ranks()).toEqual(["1 HIVE-M1", "2 HIVE-123456"]));
      expect(selected()).toEqual(["raidstead.profile.leagues.medium"]);
    });

    it("while the player's league is a guess, a retry that finds it in another league moves there", async () => {
      // small and large fail first; the player is in large
      const tries: Record<string, number> = {};
      const load = vi.fn(async (league: string) => {
        tries[league] = (tries[league] ?? 0) + 1;
        if ((league === "small" || league === "large") && tries[league] === 1) throw new Error("offline");
        return boards[league];
      });
      render(
        <LeaderboardSheet season={1} own={boards.large[0].community} load={load as never} onClose={vi.fn()} />
      );
      await screen.findByText("raidstead.leaderboard.failed");
      expect(selected()).toEqual(["raidstead.profile.leagues.small"]);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "g.try-again" }));
      });
      await waitFor(() => expect(selected()).toEqual(["raidstead.profile.leagues.large"]));
      expect(ranks()).toEqual(["1 HIVE-L1", "2 HIVE-L2"]);
      // only the failed lists were asked again
      expect(tries).toEqual({ small: 2, medium: 1, large: 2 });
    });

    it("while the player's league is a guess, a retry that loads one list but not another moves to the one still failing", async () => {
      const tries: Record<string, number> = {};
      const load = vi.fn(async (league: string) => {
        tries[league] = (tries[league] ?? 0) + 1;
        if (league === "small" && tries[league] === 1) throw new Error("offline");
        if (league === "large") throw new Error("offline");
        return boards[league];
      });
      render(
        <LeaderboardSheet season={1} own="hive-nowhere" load={load as never} onClose={vi.fn()} />
      );
      await screen.findByText("raidstead.leaderboard.failed");
      expect(selected()).toEqual(["raidstead.profile.leagues.small"]);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "g.try-again" }));
      });
      await waitFor(() => expect(selected()).toEqual(["raidstead.profile.leagues.large"]));
      expect(screen.getByText("raidstead.leaderboard.failed")).toBeTruthy();
    });

    it("lists only the tab's own league, from a server that ignores the filter", async () => {
      const load = vi.fn(async () => [...boards.large, ...boards.small, ...boards.medium]);
      render(
        <LeaderboardSheet season={1} league="medium" load={load as never} onClose={vi.fn()} />
      );
      await waitFor(() => expect(ranks()).toEqual(["1 HIVE-M1", "2 HIVE-123456"]));
    });

    it("says a list could not load, with a way to try again", async () => {
      const load = vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(boards.small);
      render(<LeaderboardSheet season={1} league="small" load={load} onClose={vi.fn()} />);
      await screen.findByText("raidstead.leaderboard.failed");
      expect(screen.queryByText("raidstead.leaderboard.empty")).toBeNull();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "g.try-again" }));
      });
      await waitFor(() => expect(ranks()).toEqual(["1 HIVE-S1"]));
      expect(load).toHaveBeenCalledTimes(2);
    });

    it("ties tabs to their panel and moves between them with the arrow keys", async () => {
      const load = vi.fn(async (league: string) => boards[league]);
      render(<LeaderboardSheet season={1} league="large" load={load as never} onClose={vi.fn()} />);
      await waitFor(() => expect(ranks()).toEqual(["1 HIVE-L1", "2 HIVE-L2"]));
      const tabs = screen.getAllByRole("tab");
      const panel = screen.getByRole("tabpanel");
      for (const tab of tabs) expect(tab.getAttribute("aria-controls")).toBe(panel.id);
      const large = screen.getByRole("tab", { name: "raidstead.profile.leagues.large" });
      expect(panel.getAttribute("aria-labelledby")).toBe(large.id);
      expect(tabs.map((x) => x.tabIndex)).toEqual([-1, -1, 0]);
      // Right from the last wraps to the first, Left from the first to the last
      await act(async () => {
        fireEvent.keyDown(large, { key: "ArrowRight" });
      });
      const small = screen.getByRole("tab", { name: "raidstead.profile.leagues.small" });
      expect(document.activeElement).toBe(small);
      expect(selected()).toEqual(["raidstead.profile.leagues.small"]);
      await waitFor(() => expect(ranks()).toEqual(["1 HIVE-S1"]));
      expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(small.id);
      await act(async () => {
        fireEvent.keyDown(small, { key: "ArrowLeft" });
      });
      expect(document.activeElement).toBe(large);
      expect(selected()).toEqual(["raidstead.profile.leagues.large"]);
    });
  });
  describe("daily streak", () => {
    const ready = () => screen.findByRole("button", { name: /raidstead.actions.rally/ });
    beforeEach(() => asUser("ann"));

    it("shows the streak as its own chip beside the alliance, not in the energy chip", async () => {
      const s = state();
      Object.assign(s.member, { streak: 5, streakBest: 9 });
      api.state.mockResolvedValue(s);
      render(<RaidsteadGame />);
      await ready();
      const chip = screen.getByText("raidstead.streak.label").closest(".rs-chip") as HTMLElement;
      expect(within(chip).getByText("raidstead.streak.value")).toBeTruthy();
      expect(shown("raidstead.streak.value")).toEqual({ count: 5 });
      // in the top row with the alliance, so season and energy keep their row
      expect(chip.closest(".rs-top-left")!.contains(screen.getByText("raidstead.alliance.label"))).toBe(true);
      const energy = screen.getByText("raidstead.energy.label").closest(".rs-chip") as HTMLElement;
      expect(within(energy).queryByText("raidstead.streak.value")).toBeNull();
      // flat dots only: no emoji
      expect(chip.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    });

    it("shows the best streak in the profile", async () => {
      const s = state();
      Object.assign(s.member, { streak: 5, streakBest: 9 });
      api.state.mockResolvedValue(s);
      render(<RaidsteadGame />);
      fireEvent.click(await screen.findByRole("button", { name: /raidstead.actions.menu/ }));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.menu.profile/ }));
      });
      const tile = within(screen.getByRole("dialog")).getByText("raidstead.profile.streak-best").closest(".rs-stat")!;
      expect(tile.textContent).toContain("raidstead.streak.value");
      expect(shown("raidstead.streak.value")).toEqual({ count: 9 });
    });

    it("shows no streak at 0 or from a server that sends none", async () => {
      const s = state();
      Object.assign(s.member, { streak: 0 });
      api.state.mockResolvedValue(s);
      const view = render(<RaidsteadGame />);
      await ready();
      expect(screen.queryByText("raidstead.streak.value")).toBeNull();
      view.unmount();
      api.state.mockResolvedValue(state());
      render(<RaidsteadGame />);
      await ready();
      expect(screen.queryByText("raidstead.streak.value")).toBeNull();
      expect(screen.queryByText("raidstead.streak.free-day-used")).toBeNull();
    });

    it("says when this week's free day is used", async () => {
      const s = state();
      Object.assign(s.member, { streak: 3, freeDayUsed: true });
      api.state.mockResolvedValue(s);
      render(<RaidsteadGame />);
      await ready();
      const note = screen.getByText("raidstead.streak.free-day-used");
      expect(note.closest(".rs-chip")!.textContent).toContain("raidstead.streak.label");
    });

    it("lists the streak badges by name in the profile", async () => {
      const s = state();
      s.account.badges = ["streak7"] as never;
      api.state.mockResolvedValue(s);
      render(<RaidsteadGame />);
      fireEvent.click(await screen.findByRole("button", { name: /raidstead.actions.menu/ }));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.menu.profile/ }));
      });
      const badge = screen.getByText("raidstead.profile.badge-list.streak7.name").closest(".rs-badge")!;
      expect(badge.classList.contains("on")).toBe(true);
      expect(screen.getByText("raidstead.profile.badge-list.helper.name")).toBeTruthy();
    });
  });

  describe("help another town", () => {
    const target = {
      community: "hive-999",
      title: "Far Field",
      league: "small",
      kind: "slug",
      hp: 300,
      maxHp: 600,
      raiders: 4,
      helpLeft: 10
    };
    const gone = () => {
      const s = state();
      Object.assign(s.alliance.boss, { alive: false, killed: true, hp: 0 });
      return s;
    };
    const helpButton = async () => {
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      return screen.findByRole("button", { name: /raidstead.help.button/ });
    };
    const openTarget = async () => {
      const button = await helpButton();
      await act(async () => {
        fireEvent.click(button);
      });
      const sheet = screen.getByRole("dialog");
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: /Far Field/ }));
      });
      return sheet;
    };
    beforeEach(() => {
      asUser("ann");
      api.help.mockResolvedValue({ targets: [target] });
    });

    it("offers to help once the player's pest was chased off, listing the server's targets", async () => {
      api.state.mockResolvedValue(gone());
      render(<RaidsteadGame />);
      const button = await helpButton();
      await act(async () => {
        fireEvent.click(button);
      });
      const sheet = screen.getByRole("dialog");
      expect(within(sheet).getByText("Far Field")).toBeTruthy();
      // a full-width action in the footer, not squeezed into the boss card
      const helpGo = screen.getByRole("button", { name: /raidstead.help.button/ });
      expect(helpGo.closest(".rs-actions")).toBeTruthy();
      expect(helpGo.closest(".rs-plate")).toBeNull();
      expect(helpGo.classList.contains("rs-help-go")).toBe(true);
      expect(within(sheet).getByRole("meter").getAttribute("aria-valuenow")).toBe("50");
      expect(shown("raidstead.help.raiders")).toEqual({ n: 4 });
    });

    it("offers no help while the player's pest is alive", async () => {
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(screen.queryByRole("button", { name: /raidstead.help.button/ })).toBeNull();
      expect(api.help).not.toHaveBeenCalled();
    });

    it("offers no help on a server without it", async () => {
      api.help.mockRejectedValue(Object.assign(new Error("Not Found"), { status: 404, code: "not_found" }));
      api.state.mockResolvedValue(gone());
      render(<RaidsteadGame />);
      await waitFor(() => expect(api.help).toHaveBeenCalled());
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(screen.queryByRole("button", { name: /raidstead.help.button/ })).toBeNull();
      expect(screen.queryByText("raidstead.errors.generic")).toBeNull();
    });

    it("attacks a target with Ink and shows its new health", async () => {
      api.state.mockResolvedValue(gone());
      api.helpAttack.mockResolvedValue({ damage: 3, hp: 150, maxHp: 600, energy: 4, helpLeft: 9, badge: null });
      render(<RaidsteadGame />);
      const sheet = await openTarget();
      const after = gone();
      after.member.energy = 4;
      api.state.mockResolvedValue(after);
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: "raidstead.actions.attack-ink" }));
      });
      expect(api.helpAttack).toHaveBeenCalledWith("hive-999", "ink");
      expect(api.attack).not.toHaveBeenCalled();
      expect(within(sheet).getByRole("meter").getAttribute("aria-valuenow")).toBe("25");
      expect(within(sheet).getByText("raidstead.help.hit")).toBeTruthy();
      expect(shown("raidstead.help.energy")).toEqual({ n: 4, max: 15 });
    });

    it("says the town has had all the help it can take", async () => {
      api.state.mockResolvedValue(gone());
      api.helpAttack.mockRejectedValue(
        Object.assign(new Error("full"), { status: 409, code: "help_full", message: "full" })
      );
      render(<RaidsteadGame />);
      const sheet = await openTarget();
      api.help.mockResolvedValue({ targets: [] }); // the server now leaves the full town out
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: "raidstead.actions.attack-ink" }));
      });
      expect(within(sheet).getByText("raidstead.help.errors.help_full")).toBeTruthy();
      // the full town leaves the list
      expect(within(sheet).queryByRole("button", { name: /Far Field/ })).toBeNull();
      expect(within(sheet).getByText("raidstead.help.none")).toBeTruthy();
      expect(enUS.raidstead.help.errors.help_full).toMatch(/all the help it can take/);
    });

    it("says the player's own pest comes first", async () => {
      api.state.mockResolvedValue(gone());
      api.helpAttack.mockRejectedValue(
        Object.assign(new Error("alive"), { status: 409, code: "own_boss_alive", message: "alive" })
      );
      render(<RaidsteadGame />);
      const sheet = await openTarget();
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: "raidstead.actions.attack-forge" }));
      });
      // said once, on the page, which outlives the card
      expect(document.querySelector(".rs-toast")!.textContent).toContain("raidstead.help.errors.own_boss_alive");
      expect(within(sheet).queryByText("raidstead.help.errors.own_boss_alive")).toBeNull();
    });

    // an answer to come later, settled by the test
    const later = <T,>() => {
      let settle!: (v: T) => void;
      const promise = new Promise<T>((r) => (settle = r));
      return { promise, settle };
    };

    it("stays on the town while its hit is on the way", async () => {
      api.state.mockResolvedValue(gone());
      const hit = later<{ damage: number; hp: number; maxHp: number; energy: number; helpLeft: number; badge: null }>();
      api.helpAttack.mockReturnValueOnce(hit.promise);
      render(<RaidsteadGame />);
      const sheet = await openTarget();
      act(() => {
        fireEvent.click(within(sheet).getByRole("button", { name: "raidstead.actions.attack-ink" }));
      });
      expect((within(sheet).getByRole("button", { name: /raidstead.help.back/ }) as HTMLButtonElement).disabled).toBe(true);
      await act(async () => {
        hit.settle({ damage: 6, hp: 294, maxHp: 600, energy: 4, helpLeft: 4, badge: null });
      });
      expect((within(sheet).getByRole("button", { name: /raidstead.help.back/ }) as HTMLButtonElement).disabled).toBe(false);
    });

    it("keeps a hit's new health over a list asked for before it", async () => {
      api.state.mockResolvedValue(gone());
      api.helpAttack.mockResolvedValue({ damage: 6, hp: 150, maxHp: 600, energy: 4, helpLeft: 0, badge: null });
      render(<RaidsteadGame />);
      const button = await helpButton();
      // opening the card asks for the list again; that answer comes after the hit
      const pending = later<{ targets: (typeof target)[] }>();
      api.help.mockReturnValueOnce(pending.promise);
      await act(async () => {
        fireEvent.click(button);
      });
      const sheet = screen.getByRole("dialog");
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: /Far Field/ }));
      });
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: "raidstead.actions.attack-ink" }));
      });
      await act(async () => {
        pending.settle({ targets: [target] });
      });
      expect(within(sheet).getByRole("meter").getAttribute("aria-valuenow")).toBe("25");
      expect(
        (within(sheet).getByRole("button", { name: "raidstead.actions.attack-ink" }) as HTMLButtonElement).disabled
      ).toBe(true);
    });

    it("keeps the newer list when two asks answer out of order, and never brings back a refused town", async () => {
      api.state.mockResolvedValue(gone());
      render(<RaidsteadGame />);
      const button = await helpButton();
      const older = later<{ targets: (typeof target)[] }>();
      const newer = later<{ targets: (typeof target)[] }>();
      api.help.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
      await act(async () => {
        fireEvent.click(button); // asks again for the open card: the older ask
      });
      const sheet = screen.getByRole("dialog");
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: /Far Field/ }));
      });
      api.helpAttack.mockRejectedValueOnce(
        Object.assign(new Error("full"), { status: 409, code: "help_full", message: "full" })
      );
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: "raidstead.actions.attack-ink" }));
      });
      // the refusal asked again: the newer ask answers first, then the older one
      await act(async () => {
        newer.settle({ targets: [] });
      });
      await act(async () => {
        older.settle({ targets: [target] });
      });
      expect(within(sheet).queryByRole("button", { name: /Far Field/ })).toBeNull();
      expect(within(sheet).getByText("raidstead.help.none")).toBeTruthy();
    });

    // a refresh of the state, here by claiming quests
    const claimQuests = async () => {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.quests/ }));
      });
      await act(async () => {
        fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /raidstead.quests.claim/ }));
      });
    };

    it("asks for the list again with the next state after a failed ask", async () => {
      api.help
        .mockRejectedValueOnce(Object.assign(new Error("down"), { status: 502, code: "error" }))
        .mockResolvedValue({ targets: [target] });
      // every answer a new state, as from the server
      api.state.mockImplementation(async () => gone());
      api.quests.mockResolvedValue({ claimed: [], quests: [], energy: 5 });
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(screen.queryByRole("button", { name: /raidstead.help.button/ })).toBeNull();
      await claimQuests();
      expect(await screen.findByRole("button", { name: /raidstead.help.button/ })).toBeTruthy();
    });

    it("does not ask a server without help again with every state", async () => {
      api.help.mockRejectedValue(Object.assign(new Error("Not Found"), { status: 404, code: "not_found" }));
      // every answer a new state, as from the server
      api.state.mockImplementation(async () => gone());
      api.quests.mockResolvedValue({ claimed: [], quests: [], energy: 5 });
      render(<RaidsteadGame />);
      await waitFor(() => expect(api.help).toHaveBeenCalledTimes(1));
      await claimQuests();
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(api.help).toHaveBeenCalledTimes(1);
    });

    it("ignores a list asked for another day", async () => {
      const day3 = later<{ targets: (typeof target)[] }>();
      api.help.mockReturnValueOnce(day3.promise).mockResolvedValue({ targets: [] });
      api.state.mockResolvedValue(gone());
      api.quests.mockResolvedValue({ claimed: [], quests: [], energy: 5 });
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      // a new day comes in with the next state (here, after claiming quests)
      const day4 = gone();
      day4.calendar.day = 4;
      api.state.mockResolvedValue(day4);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.actions.quests/ }));
      });
      await act(async () => {
        fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /raidstead.quests.claim/ }));
      });
      await waitFor(() => expect(api.help).toHaveBeenCalledTimes(2));
      await act(async () => {
        day3.settle({ targets: [target] });
      });
      expect(screen.queryByRole("button", { name: /raidstead.help.button/ })).toBeNull();
    });

    it("tells on the page that the player's own pest is back, after the card closes", async () => {
      api.state.mockResolvedValue(gone());
      api.helpAttack.mockRejectedValue(
        Object.assign(new Error("alive"), { status: 409, code: "own_boss_alive", message: "alive" })
      );
      render(<RaidsteadGame />);
      const sheet = await openTarget();
      api.state.mockResolvedValue(state()); // the next pest is in town
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: "raidstead.actions.attack-ink" }));
      });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.querySelector(".rs-toast")!.textContent).toContain("raidstead.help.errors.own_boss_alive");
    });

    it("does not show one town's refusal under the next town", async () => {
      const other = { ...target, community: "hive-888", title: "Near Field" };
      api.help.mockResolvedValue({ targets: [target, other] });
      api.state.mockResolvedValue(gone());
      api.helpAttack.mockRejectedValue(
        Object.assign(new Error("full"), { status: 409, code: "help_full", message: "full" })
      );
      render(<RaidsteadGame />);
      const sheet = await openTarget();
      api.help.mockResolvedValue({ targets: [other] }); // the full town has left the list
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: "raidstead.actions.attack-ink" }));
      });
      // back on the list, which says why the town left
      expect(within(sheet).getByText("raidstead.help.errors.help_full")).toBeTruthy();
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: /Near Field/ }));
      });
      expect(within(sheet).queryByText("raidstead.help.errors.help_full")).toBeNull();
    });

    it("asks for the state again after a refused help attack", async () => {
      api.state.mockResolvedValue(gone());
      api.helpAttack.mockRejectedValue(
        Object.assign(new Error("slow"), { status: 429, code: "too_fast", message: "slow" })
      );
      render(<RaidsteadGame />);
      const sheet = await openTarget();
      const before = api.state.mock.calls.length;
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: "raidstead.actions.attack-ink" }));
      });
      expect(api.state.mock.calls.length).toBe(before + 1);
    });

    it("keeps focus in the card when it changes what it shows", async () => {
      api.state.mockResolvedValue(gone());
      api.helpAttack.mockRejectedValue(
        Object.assign(new Error("full"), { status: 409, code: "help_full", message: "full" })
      );
      render(<RaidsteadGame />);
      const sheet = await openTarget();
      expect(document.activeElement).toBe(within(sheet).getByRole("heading", { name: "raidstead.bosses.slug.name" }));
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: "raidstead.help.back" }));
      });
      expect(document.activeElement).toBe(within(sheet).getByRole("heading", { name: "raidstead.help.title" }));
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: /Far Field/ }));
      });
      // the town leaves the list: back on the list's heading, not on the page behind
      api.help.mockResolvedValue({ targets: [] });
      await act(async () => {
        fireEvent.click(within(sheet).getByRole("button", { name: "raidstead.actions.attack-ink" }));
      });
      expect(document.activeElement).toBe(within(sheet).getByRole("heading", { name: "raidstead.help.title" }));
    });
  });

  describe("tell my alliance", () => {
    // the locale's own English, so the line reads as it will be sent
    const realT = (key: string, values: Record<string, unknown> = {}) => {
      const text = key
        .split(".")
        .reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), enUS);
      return typeof text === "string"
        ? text.replace(/\{\{(\w+)\}\}/g, (_, k) => String(values[k] ?? ""))
        : key;
    };
    const scouted = () => {
      const s = state();
      s.alliance.boss.weakness = "forge" as never;
      return s;
    };
    const shareButton = async () => {
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      return screen.findByRole("button", { name: /raidstead.share.button/ });
    };
    let fetchSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      asUser("ann");
      vi.mocked(i18next.t).mockImplementation(((key: string, values?: Record<string, unknown>) =>
        key.startsWith("raidstead.share.line") || key.startsWith("raidstead.bosses.") || key.startsWith("raidstead.types.")
          ? realT(key, values)
          : key) as never);
    });
    afterEach(() => {
      vi.mocked(i18next.t).mockImplementation(((key: string) => key) as never);
      fetchSpy?.mockRestore();
    });

    it("sends the line to the community's chat channel when the player is in it", async () => {
      api.state.mockResolvedValue(scouted());
      fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((async (url: string) =>
        url === "/api/mattermost/me"
          ? new Response(JSON.stringify({ username: "ann" }))
          : url === "/api/mattermost/channels"
            ? new Response(JSON.stringify({ channels: [{ id: "ch1", name: "hive-123456", display_name: "Ink & Oak", type: "O" }] }))
            : new Response(JSON.stringify({ post: { id: "p1" } }))) as never);
      render(<RaidsteadGame />);
      const button = await shareButton();
      await act(async () => {
        fireEvent.click(button);
      });
      const post = fetchSpy.mock.calls.find(([u]) => u === "/api/mattermost/channels/ch1/posts");
      expect(post).toBeTruthy();
      expect(JSON.parse((post![1] as RequestInit).body as string).message).toContain("weak to Forge");
      expect(screen.getByText("raidstead.share.sent")).toBeTruthy();
    });

    it("copies the line and says so without a chat channel", async () => {
      api.state.mockResolvedValue(scouted());
      fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((async () =>
        new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 })) as never);
      const writeText = vi.fn(async () => undefined);
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
      try {
        render(<RaidsteadGame />);
        const button = await shareButton();
        await act(async () => {
          fireEvent.click(button);
        });
        expect(writeText).toHaveBeenCalledWith(expect.stringContaining("weak to Forge"));
        expect(screen.getByText("raidstead.share.copied")).toBeTruthy();
        expect(fetchSpy.mock.calls.some(([u]) => String(u).endsWith("/posts"))).toBe(false);
      } finally {
        delete (navigator as unknown as { clipboard?: unknown }).clipboard;
      }
    });

    // a clipboard that records when it is written, in one list with the requests
    const steps: string[] = [];
    const fakeClipboard = (ok = true) => {
      const writeText = vi.fn(async () => {
        steps.push("copy");
        if (!ok) throw new Error("NotAllowedError");
      });
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
      return writeText;
    };
    // `owner`: whose chat session the cookie holds (null: no session)
    const inChannel = (owner: string | null = "ann") =>
      vi.spyOn(globalThis, "fetch").mockImplementation((async (url: string) => {
        steps.push(`fetch ${url}`);
        if (url === "/api/mattermost/me")
          return owner
            ? new Response(JSON.stringify({ username: owner }))
            : new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
        return url === "/api/mattermost/channels"
          ? new Response(JSON.stringify({ channels: [{ id: "ch1", name: "hive-123456", display_name: "Ink & Oak", type: "O" }] }))
          : new Response(JSON.stringify({ post: { id: "p1" } }));
      }) as never);
    const chatCalls = () => fetchSpy.mock.calls.filter(([u]) => String(u).startsWith("/api/mattermost"));
    beforeEach(() => {
      steps.length = 0;
    });
    afterEach(() => {
      delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    });

    it("copies the line inside the tap, before any request", async () => {
      api.state.mockResolvedValue(scouted());
      fetchSpy = inChannel();
      fakeClipboard();
      render(<RaidsteadGame />);
      const button = await shareButton();
      await act(async () => {
        fireEvent.click(button);
      });
      expect(steps[0]).toBe("copy");
      expect(steps).toContain("fetch /api/mattermost/channels/ch1/posts");
      expect(screen.getByText("raidstead.share.sent")).toBeTruthy();
    });

    it("never asks the chat for a player who is not the Ecency user", async () => {
      // a guest: playing as ann with no Ecency login, so the chat session is not theirs
      asUser(null);
      api.state.mockResolvedValue(scouted());
      fetchSpy = inChannel();
      const writeText = fakeClipboard();
      render(<RaidsteadGame />);
      const button = await shareButton();
      await act(async () => {
        fireEvent.click(button);
      });
      expect(chatCalls()).toHaveLength(0);
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("weak to Forge"));
      expect(screen.getByText("raidstead.share.copied")).toBeTruthy();
    });

    it("does not post with a chat session left over from another account", async () => {
      api.state.mockResolvedValue(scouted());
      fetchSpy = inChannel("carol");
      fakeClipboard();
      render(<RaidsteadGame />);
      const button = await shareButton();
      await act(async () => {
        fireEvent.click(button);
      });
      expect(steps.filter((x) => x.startsWith("fetch"))).toEqual(["fetch /api/mattermost/me"]);
      expect(screen.getByText("raidstead.share.copied")).toBeTruthy();
    });

    it("copies when there is no chat session", async () => {
      api.state.mockResolvedValue(scouted());
      fetchSpy = inChannel(null);
      fakeClipboard();
      render(<RaidsteadGame />);
      const button = await shareButton();
      await act(async () => {
        fireEvent.click(button);
      });
      expect(steps.filter((x) => x.startsWith("fetch"))).toEqual(["fetch /api/mattermost/me"]);
      expect(screen.getByText("raidstead.share.copied")).toBeTruthy();
    });

    it("posts when the chat session is the player's own", async () => {
      api.state.mockResolvedValue(scouted());
      fetchSpy = inChannel("ann");
      fakeClipboard();
      render(<RaidsteadGame />);
      const button = await shareButton();
      await act(async () => {
        fireEvent.click(button);
      });
      expect(steps).toEqual([
        "copy",
        "fetch /api/mattermost/me",
        "fetch /api/mattermost/channels",
        "fetch /api/mattermost/channels/ch1/posts"
      ]);
      expect(screen.getByText("raidstead.share.sent")).toBeTruthy();
    });

    it("does not post once the Ecency user has switched while the channels were asked for", async () => {
      api.state.mockResolvedValue(scouted());
      let channels!: (r: Response) => void;
      fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((async (url: string) => {
        steps.push(`fetch ${url}`);
        if (url === "/api/mattermost/me") return new Response(JSON.stringify({ username: "ann" }));
        if (url === "/api/mattermost/channels") return new Promise<Response>((r) => (channels = r));
        return new Response(JSON.stringify({ post: { id: "p1" } }));
      }) as never);
      fakeClipboard();
      const view = render(<RaidsteadGame />);
      const button = await shareButton();
      await act(async () => {
        fireEvent.click(button);
      });
      await waitFor(() => expect(steps).toContain("fetch /api/mattermost/channels"));
      asUser("bob");
      view.rerender(<RaidsteadGame />);
      await act(async () => {
        channels(new Response(JSON.stringify({ channels: [{ id: "ch1", name: "hive-123456", display_name: "Ink & Oak", type: "O" }] })));
      });
      expect(steps.some((x) => x.endsWith("/posts"))).toBe(false);
    });

    it("sends once for two quick taps", async () => {
      api.state.mockResolvedValue(scouted());
      fetchSpy = inChannel();
      fakeClipboard();
      render(<RaidsteadGame />);
      const button = await shareButton();
      await act(async () => {
        fireEvent.click(button);
        fireEvent.click(button);
      });
      expect(chatCalls().filter(([u]) => String(u).endsWith("/posts"))).toHaveLength(1);
    });

    it("does not say copied when nothing could be copied or sent", async () => {
      api.state.mockResolvedValue(scouted());
      fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((async () =>
        new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 })) as never);
      fakeClipboard(false);
      render(<RaidsteadGame />);
      const button = await shareButton();
      await act(async () => {
        fireEvent.click(button);
      });
      expect(screen.queryByText("raidstead.share.copied")).toBeNull();
      expect(screen.getByText("raidstead.share.manual")).toBeTruthy();
      expect(shown("raidstead.share.manual")).toEqual({ line: expect.stringContaining("weak to Forge") });
    });

    it("sits with the other actions, naming the type it shares", async () => {
      api.state.mockResolvedValue(scouted());
      render(<RaidsteadGame />);
      const button = await shareButton();
      expect(button.closest(".rs-secondary")).toBeTruthy();
      expect(button.className).toBe("rs-sec");
      expect(document.querySelector(".rs-plate")!.contains(button)).toBe(false);
      expect(shown("raidstead.share.sub")).toEqual({ type: "Forge" });
    });

    it("offers no share before a scout", async () => {
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(screen.queryByRole("button", { name: /raidstead.share.button/ })).toBeNull();
    });
  });

  // the quiet days between seasons (29 and 30): the week's last pest is gone
  const quiet = (day = 29) => {
    const s = state();
    s.calendar = { ...s.calendar, day, week: 4, resting: true };
    s.alliance.week = 4;
    s.alliance.boss.alive = false;
    localStorage.setItem("ecency_raidstead_seen_week", JSON.stringify("1-4"));
    return s;
  };

  describe("festival pest", () => {
    const fest = () => ({
      season: 1,
      kind: "queen",
      hp: 2400,
      maxHp: 3000,
      chasedOff: false,
      top: [
        { community: "hive-123456", title: "Ink & Oak", damage: 300 },
        { community: "hive-2", title: "Far Field", damage: 200 }
      ],
      energy: 5,
      maxEnergy: 5,
      myDamage: 40,
      canPlay: true
    });
    const plate = () => screen.findByRole("region", { name: "raidstead.festival.title" });
    const atk = (type: string) => screen.getByRole("button", { name: `raidstead.actions.attack-${type}` }) as HTMLButtonElement;

    it("shows the festival pest and its shared health on day 29", async () => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockResolvedValue(fest());
      render(<RaidsteadGame />);
      const p = await plate();
      expect(within(p).getByText("raidstead.bosses.queen.name")).toBeTruthy();
      expect(within(p).getByRole("meter").getAttribute("aria-valuenow")).toBe("80");
      expect(shown("raidstead.boss.hp")).toEqual({ hp: 2400, max: 3000 });
      expect(shown("raidstead.energy.value")).toEqual({ n: 5, max: 5 });
      // plain damage: no weakness to find
      expect(screen.queryByText("raidstead.boss.weak-unknown")).toBeNull();
      expect(atk("ink").disabled).toBe(false);
      // the scene shows the festival pest, in town (the scene is synced in an
      // effect, which can run after the plate is already in the page)
      await waitFor(() =>
        expect(vi.mocked(scene.sync).mock.calls.at(-1)?.[0]).toMatchObject({ boss: { kind: "queen", alive: true } })
      );
      // the top alliances by festival damage, on a card from the plate
      fireEvent.click(within(p).getByRole("button", { name: "raidstead.festival.about" }));
      const sheet = screen.getByRole("dialog");
      expect(within(sheet).getByText("Far Field")).toBeTruthy();
      expect(within(sheet).getByText("Ink & Oak")).toBeTruthy();
    });

    it("posts the type of a hit and shows the new shared health", async () => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockResolvedValue(fest());
      api.festivalAttack.mockResolvedValue({ ...fest(), hp: 1500, energy: 4, damage: 12, badge: "festival" });
      render(<RaidsteadGame />);
      const p = await plate();
      // what the next ask brings once the hit has landed
      api.festival.mockResolvedValue({ ...fest(), hp: 1500, energy: 4 });
      await act(async () => {
        fireEvent.click(atk("signal"));
      });
      expect(api.festivalAttack).toHaveBeenCalledWith("signal");
      expect(api.attack).not.toHaveBeenCalled();
      expect(within(p).getByRole("meter").getAttribute("aria-valuenow")).toBe("50");
      expect(shown("raidstead.boss.hp")).toEqual({ hp: 1500, max: 3000 });
      expect(shown("raidstead.energy.value")).toEqual({ n: 4, max: 5 });
      const toast = document.querySelector(".rs-toast")!.textContent;
      expect(toast).toContain("raidstead.festival.hit");
      expect(toast).toContain("raidstead.festival.badge");
      expect(shown("raidstead.festival.hit")).toEqual({ dmg: 12 });
    });

    it("says the festival is for this season's raiders", async () => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockResolvedValue(fest());
      api.festivalAttack.mockRejectedValue(
        Object.assign(new Error("x"), { status: 403, code: "not_this_season", message: "x" })
      );
      render(<RaidsteadGame />);
      await plate();
      await act(async () => {
        fireEvent.click(atk("ink"));
      });
      expect(document.querySelector(".rs-toast")!.textContent).toContain("raidstead.festival.errors.not_this_season");
      expect(enUS.raidstead.festival.errors.not_this_season).toMatch(/this season's raiders/);
    });

    it("keeps the buttons shut for a player who did not raid this season, and says why", async () => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockResolvedValue({ ...fest(), canPlay: false });
      render(<RaidsteadGame />);
      await plate();
      expect(atk("ink").disabled).toBe(true);
      expect(screen.getAllByText("raidstead.festival.raiders-only").length).toBeGreaterThan(0);
    });

    it("shows a festival pest that was chased off", async () => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockResolvedValue({ ...fest(), hp: 0, chasedOff: true });
      render(<RaidsteadGame />);
      const p = await plate();
      expect(within(p).getByText("raidstead.festival.chased")).toBeTruthy();
      expect(atk("forge").disabled).toBe(true);
      await waitFor(() =>
        expect(vi.mocked(scene.sync).mock.calls.at(-1)?.[0]).toMatchObject({ boss: { kind: "queen", alive: false } })
      );
    });

    // an older server (404), or a season without one: season 1's quiet days answer 409 not_festival
    it.each([
      [404, "not_found"],
      [409, "not_festival"]
    ])("keeps today's quiet-day screen when the server has no festival (%s %s)", async (status, code) => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockRejectedValue(Object.assign(new Error("x"), { status, code, message: "x" }));
      render(<RaidsteadGame />);
      await screen.findByText("raidstead.boss.chased");
      await waitFor(() => expect(api.festival).toHaveBeenCalled());
      await act(async () => undefined);
      expect(screen.queryByRole("region", { name: "raidstead.festival.title" })).toBeNull();
      expect(screen.getByText("raidstead.boss.next")).toBeTruthy();
      expect(atk("ink").disabled).toBe(true);
      fireEvent.keyDown(window, { key: "1" });
      expect(api.festivalAttack).not.toHaveBeenCalled();
    });

    it("is not asked for on a raid day", async () => {
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      await act(async () => undefined);
      expect(api.festival).not.toHaveBeenCalled();
    });

    it("shows festival energy in the energy chip, the day's energy from the server, in labels that stay one line", async () => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockResolvedValue({ ...fest(), energy: 3 });
      render(<RaidsteadGame />);
      const p = await plate();
      // the same short words as on raid days: longer ones wrap on a phone
      expect(screen.getByText("raidstead.energy.label")).toBeTruthy();
      expect(shown("raidstead.energy.value")).toEqual({ n: 3, max: 5 });
      expect(screen.getAllByText("raidstead.actions.cost")).toHaveLength(3);
      fireEvent.click(within(p).getByRole("button", { name: "raidstead.festival.about" }));
      expect(shown("raidstead.festival.desc")).toEqual({ max: 5 });
    });

    it("asks for the state again after a hit, landed or refused", async () => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockResolvedValue(fest());
      api.festivalAttack.mockResolvedValueOnce({ ...fest(), hp: 2394, energy: 4, damage: 6 });
      render(<RaidsteadGame />);
      await plate();
      const before = api.state.mock.calls.length;
      await act(async () => {
        fireEvent.click(atk("ink"));
      });
      await waitFor(() => expect(api.state.mock.calls.length).toBe(before + 1));
      api.festivalAttack.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 409, code: "no_energy", message: "x" }));
      // past the double-tap guard
      await new Promise((r) => setTimeout(r, 460));
      await act(async () => {
        fireEvent.click(atk("ink"));
      });
      await waitFor(() => expect(api.state.mock.calls.length).toBe(before + 2));
    });

    it("asks again after a rate limit, and shows the plate", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        // each answer a new state, as from the server
        api.state.mockImplementation(async () => quiet());
        api.festival.mockResolvedValue(fest());
        api.festival.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 429, code: "rate_limited", message: "x" }));
        render(<RaidsteadGame />);
        await waitFor(() => expect(api.festival).toHaveBeenCalledTimes(1));
        expect(screen.queryByRole("region", { name: "raidstead.festival.title" })).toBeNull();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_500);
        });
        expect(await plate()).toBeTruthy();
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps the festival card open when day 29 turns into day 30", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        api.state.mockResolvedValue(quiet(29));
        api.festival.mockResolvedValue({ ...fest(), energy: 1 });
        render(<RaidsteadGame />);
        fireEvent.click(within(await plate()).getByRole("button", { name: "raidstead.festival.about" }));
        expect(screen.getByRole("dialog", { name: "raidstead.festival.title" })).toBeTruthy();
        // day 30's festival is still on its way
        let answer: (f: unknown) => void = () => undefined;
        api.festival.mockReturnValue(new Promise((r) => (answer = r)));
        const asked = api.festival.mock.calls.length;
        api.state.mockResolvedValue(quiet(30));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_500);
        });
        expect(screen.getByRole("dialog", { name: "raidstead.festival.title" })).toBeTruthy();
        // day 30 is asked for anew, and its fresh energy replaces day 29's
        expect(api.festival.mock.calls.length).toBeGreaterThan(asked);
        await act(async () => answer({ ...fest(), energy: 5 }));
        expect(shown("raidstead.energy.value")).toEqual({ n: 5, max: 5 });
      } finally {
        vi.useRealTimers();
      }
    });

    it("closes the festival card when the festival goes, so the raid answers keys again", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        api.state.mockResolvedValue(quiet(29));
        api.festival.mockResolvedValue(fest());
        render(<RaidsteadGame />);
        fireEvent.click(within(await plate()).getByRole("button", { name: "raidstead.festival.about" }));
        expect(screen.getByRole("dialog", { name: "raidstead.festival.title" })).toBeTruthy();
        api.festival.mockRejectedValue({ status: 404, code: "not_found", message: "x" });
        api.state.mockResolvedValue({ ...quiet(29) });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_500);
        });
        expect(screen.queryByRole("dialog")).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps the festival when an answer cannot be read", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        api.state.mockResolvedValue(quiet(29));
        api.festival.mockResolvedValue(fest());
        render(<RaidsteadGame />);
        await plate();
        api.festival.mockResolvedValue({ season: 1 });
        api.state.mockResolvedValue({ ...quiet(29) });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_500);
        });
        expect(screen.queryByRole("region", { name: "raidstead.festival.title" })).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not let a hit from day 29 that answers on day 30 change the day 30 festival", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        api.state.mockImplementation(async () => quiet(29));
        api.festival.mockResolvedValue(fest());
        let hit!: (r: unknown) => void;
        api.festivalAttack.mockReturnValueOnce(new Promise((r) => (hit = r)));
        render(<RaidsteadGame />);
        await plate();
        await act(async () => {
          fireEvent.click(atk("ink"));
        });
        // day 30 comes while the hit is on its way; its festival answers later
        let day30!: (r: unknown) => void;
        api.state.mockImplementation(async () => quiet(30));
        api.festival.mockReturnValue(new Promise((r) => (day30 = r)));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_500);
        });
        await act(async () => hit({ ...fest(), hp: 2390, energy: 4, damage: 10 }));
        expect(shown("raidstead.boss.hp")).not.toEqual({ hp: 2390, max: 3000 });
        await act(async () => day30({ ...fest(), hp: 2000, energy: 5 }));
        expect(shown("raidstead.boss.hp")).toEqual({ hp: 2000, max: 3000 });
        expect(shown("raidstead.energy.value")).toEqual({ n: 5, max: 5 });
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not let an older hit's 'no festival' hide the festival of the day after", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        api.state.mockImplementation(async () => quiet(29));
        api.festival.mockResolvedValue(fest());
        let refuse!: (e: unknown) => void;
        api.festivalAttack.mockReturnValueOnce(new Promise((_, r) => (refuse = r)));
        render(<RaidsteadGame />);
        await plate();
        await act(async () => {
          fireEvent.click(atk("ink"));
        });
        api.state.mockImplementation(async () => quiet(30));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_500);
        });
        await act(async () => refuse(Object.assign(new Error("x"), { status: 409, code: "not_festival", message: "x" })));
        await act(async () => undefined);
        expect(screen.queryByRole("region", { name: "raidstead.festival.title" })).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps the newest hit's numbers when an older hit answers after it", async () => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockResolvedValue(fest());
      let first!: (r: unknown) => void;
      let second!: (r: unknown) => void;
      api.festivalAttack
        .mockReturnValueOnce(new Promise((r) => (first = r)))
        .mockReturnValueOnce(new Promise((r) => (second = r)));
      render(<RaidsteadGame />);
      await plate();
      // the asks after each hit stay out of the way
      api.festival.mockReturnValue(new Promise(() => undefined));
      await act(async () => {
        fireEvent.click(atk("ink"));
      });
      // past the double-tap guard
      await new Promise((r) => setTimeout(r, 460));
      await act(async () => {
        fireEvent.click(atk("ink"));
      });
      expect(api.festivalAttack).toHaveBeenCalledTimes(2);
      await act(async () => second({ ...fest(), hp: 2380, energy: 3, damage: 10 }));
      await act(async () => first({ ...fest(), hp: 2390, energy: 4, damage: 10 }));
      expect(shown("raidstead.boss.hp")).toEqual({ hp: 2380, max: 3000 });
      expect(shown("raidstead.energy.value")).toEqual({ n: 3, max: 5 });
    });

    it("gives the energy back when the server refuses a hit, even if the state cannot be asked again", async () => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockResolvedValue(fest());
      render(<RaidsteadGame />);
      await plate();
      api.state.mockRejectedValue({ status: 0, code: "offline", message: "x" });
      api.festivalAttack.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 429, code: "rate_limited", message: "x" }));
      await act(async () => {
        fireEvent.click(atk("ink"));
      });
      await act(async () => undefined);
      expect(shown("raidstead.energy.value")).toEqual({ n: 5, max: 5 });
    });

    it("gives each refused hit its own energy back, even while a newer hit is on its way", async () => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockResolvedValue({ ...fest(), energy: 2 });
      const refused = () => Object.assign(new Error("x"), { status: 429, code: "rate_limited", message: "x" });
      let refuse1!: (e: unknown) => void;
      let refuse2!: (e: unknown) => void;
      api.festivalAttack
        .mockReturnValueOnce(new Promise((_, r) => (refuse1 = r)))
        .mockReturnValueOnce(new Promise((_, r) => (refuse2 = r)));
      render(<RaidsteadGame />);
      await plate();
      // the state cannot be asked again: only the refunds put the energy right
      api.state.mockRejectedValue({ status: 0, code: "offline", message: "x" });
      await act(async () => {
        fireEvent.click(atk("ink"));
      });
      await new Promise((r) => setTimeout(r, 460));
      await act(async () => {
        fireEvent.click(atk("ink"));
      });
      expect(shown("raidstead.energy.value")).toEqual({ n: 0, max: 5 });
      // the older hit refused while the newer is still on its way: one back, one still out
      await act(async () => refuse1(refused()));
      expect(shown("raidstead.energy.value")).toEqual({ n: 1, max: 5 });
      await act(async () => refuse2(refused()));
      expect(shown("raidstead.energy.value")).toEqual({ n: 2, max: 5 });
    });

    it("does not give back a refused hit that a festival answer since then already counts", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        api.state.mockImplementation(async () => quiet());
        api.festival.mockResolvedValue(fest());
        const refused = () => Object.assign(new Error("x"), { status: 429, code: "rate_limited", message: "x" });
        let refuse1!: (e: unknown) => void;
        let refuse2!: (e: unknown) => void;
        api.festivalAttack
          .mockReturnValueOnce(new Promise((_, r) => (refuse1 = r)))
          .mockReturnValueOnce(new Promise((_, r) => (refuse2 = r)));
        render(<RaidsteadGame />);
        await plate();
        await act(async () => {
          fireEvent.click(atk("ink"));
        });
        expect(shown("raidstead.energy.value")).toEqual({ n: 4, max: 5 });
        // the next state brings a festival answer: the first hit has not spent anything yet
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_500);
        });
        expect(shown("raidstead.energy.value")).toEqual({ n: 5, max: 5 });
        await act(async () => {
          fireEvent.click(atk("ink"));
        });
        expect(shown("raidstead.energy.value")).toEqual({ n: 4, max: 5 });
        // from here the state cannot be asked again
        api.state.mockRejectedValue({ status: 0, code: "offline", message: "x" });
        await act(async () => refuse1(refused()));
        expect(shown("raidstead.energy.value")).toEqual({ n: 4, max: 5 });
        await act(async () => refuse2(refused()));
        expect(shown("raidstead.energy.value")).toEqual({ n: 5, max: 5 });
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps the energy spent when it cannot tell whether a hit landed", async () => {
      api.state.mockResolvedValue(quiet());
      api.festival.mockResolvedValue(fest());
      render(<RaidsteadGame />);
      await plate();
      api.state.mockRejectedValue({ status: 0, code: "offline", message: "x" });
      api.festivalAttack.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 0, code: "offline", message: "x" }));
      await act(async () => {
        fireEvent.click(atk("ink"));
      });
      await act(async () => undefined);
      expect(shown("raidstead.energy.value")).toEqual({ n: 4, max: 5 });
    });

    it("lists the Festival badge on the profile", async () => {
      const s = quiet();
      s.account.badges = ["festival"] as never[];
      api.state.mockResolvedValue(s);
      render(<RaidsteadGame />);
      fireEvent.click(await screen.findByRole("button", { name: /raidstead.actions.menu/ }));
      fireEvent.click(screen.getByRole("button", { name: /raidstead.menu.profile/ }));
      const badge = screen.getByText("raidstead.profile.badge-list.festival.name").closest(".rs-badge")!;
      expect(badge.classList.contains("on")).toBe(true);
      expect(enUS.raidstead.profile["badge-list"].festival.name).toBeTruthy();
    });
  });

  describe("season wrapped", () => {
    const totals = () => ({
      season: 1,
      account: "ann",
      alliance: { community: "hive-123456", title: "Ink & Oak", league: "small", rank: 3 },
      attacks: 120,
      damage: 1500,
      daysPlayed: 20,
      kills: 3,
      lastHits: 2,
      builds: 4,
      bestStreak: 9,
      badges: 5
    });
    const card = () => screen.findByRole("dialog", { name: "raidstead.wrapped.title" });
    const openFromMenu = async () => {
      fireEvent.click(await screen.findByRole("button", { name: /raidstead.actions.menu/ }));
      fireEvent.click(await screen.findByRole("button", { name: /raidstead.menu.wrapped/ }));
      return card();
    };

    it("shows each of the season's numbers", async () => {
      api.state.mockResolvedValue(quiet());
      api.wrapped.mockResolvedValue(totals());
      render(<RaidsteadGame />);
      const c = await card();
      for (const n of ["120", (1500).toLocaleString(), "20", "2", "3", "4", "5"]) {
        expect(within(c).getByText(n)).toBeTruthy();
      }
      expect(shown("raidstead.streak.value")).toEqual({ count: 9 });
      expect(shown("raidstead.wrapped.rank")).toMatchObject({ name: "Ink & Oak", rank: 3 });
      expect(api.wrapped).toHaveBeenCalledWith(1);
    });

    it("is not there on day 28, and shows on day 29", async () => {
      const last = state();
      last.calendar = { ...last.calendar, day: 28, week: 4 };
      last.alliance.week = 4;
      localStorage.setItem("ecency_raidstead_seen_week", JSON.stringify("1-4"));
      api.state.mockResolvedValue(last);
      api.wrapped.mockResolvedValue(totals());
      const first = render(<RaidsteadGame />);
      fireEvent.click(await screen.findByRole("button", { name: /raidstead.actions.menu/ }));
      expect(screen.queryByRole("button", { name: /raidstead.menu.wrapped/ })).toBeNull();
      expect(screen.queryByRole("dialog", { name: "raidstead.wrapped.title" })).toBeNull();
      expect(api.wrapped).not.toHaveBeenCalled();
      first.unmount();

      api.state.mockResolvedValue(quiet());
      render(<RaidsteadGame />);
      expect(await card()).toBeTruthy();
    });

    it("opens by itself once a season, then from the menu", async () => {
      api.state.mockResolvedValue(quiet());
      api.wrapped.mockResolvedValue(totals());
      const first = render(<RaidsteadGame />);
      await card();
      fireEvent.click(screen.getByRole("button", { name: "g.close" }));
      first.unmount();
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.menu/ });
      await act(async () => undefined);
      expect(screen.queryByRole("dialog", { name: "raidstead.wrapped.title" })).toBeNull();
      expect(await openFromMenu()).toBeTruthy();
    });

    it("closes the card when the season rolls over, so the raid answers keys again", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        api.state.mockResolvedValue(quiet(30));
        api.wrapped.mockResolvedValue(totals());
        render(<RaidsteadGame />);
        await card();
        const next = state();
        next.calendar = { ...next.calendar, season: 2, day: 1 };
        localStorage.setItem("ecency_raidstead_seen_week", JSON.stringify("2-1"));
        api.state.mockResolvedValue(next);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_500);
        });
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        fireEvent.keyDown(window, { key: "1" });
        await waitFor(() => expect(api.attack).toHaveBeenCalled());
      } finally {
        vi.useRealTimers();
      }
    });

    it("opens by itself once a season for each account that plays in this browser", async () => {
      const as = (name: string) => {
        asUser(name);
        box.stored = { account: name, token: `rs1_${name}`, expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
        const s = quiet();
        s.account.name = name;
        api.state.mockResolvedValue(s);
        api.wrapped.mockResolvedValue({ ...totals(), account: name });
      };
      as("ann");
      let view = render(<RaidsteadGame />);
      await card();
      fireEvent.click(screen.getByRole("button", { name: "g.close" }));
      view.unmount();
      as("bob");
      view = render(<RaidsteadGame />);
      await card();
      fireEvent.click(screen.getByRole("button", { name: "g.close" }));
      view.unmount();
      as("ann");
      render(<RaidsteadGame />);
      await waitFor(() => expect(api.wrapped).toHaveBeenCalledTimes(3));
      await act(async () => undefined);
      expect(screen.queryByRole("dialog", { name: "raidstead.wrapped.title" })).toBeNull();
    });

    it("asks for the totals again on a later state after a failed ask, and not after a 'none'", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        api.state.mockImplementation(async () => quiet());
        api.wrapped.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 503, code: "error", message: "x" }));
        api.wrapped.mockResolvedValueOnce(totals());
        render(<RaidsteadGame />);
        await waitFor(() => expect(api.wrapped).toHaveBeenCalledTimes(1));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_500);
        });
        expect(await card()).toBeTruthy();
        expect(api.wrapped).toHaveBeenCalledTimes(2);
        // the totals are there: later states do not ask again
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_500);
        });
        expect(api.wrapped).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not ask again for a season the server has no totals for", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        api.state.mockImplementation(async () => quiet());
        render(<RaidsteadGame />);
        await waitFor(() => expect(api.wrapped).toHaveBeenCalledTimes(1));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_500);
        });
        expect(api.state.mock.calls.length).toBeGreaterThan(1);
        expect(api.wrapped).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps the card when last hits and buildings were not counted that season", async () => {
      api.state.mockResolvedValue(quiet());
      api.wrapped.mockResolvedValue({ ...totals(), lastHits: null, builds: null });
      render(<RaidsteadGame />);
      const c = await card();
      expect(within(c).getByText("120")).toBeTruthy();
      expect(within(c).queryByText("raidstead.wrapped.stats.last-hits")).toBeNull();
      expect(within(c).queryByText("raidstead.wrapped.stats.builds")).toBeNull();
    });

    it("is hidden when the server has no totals for the player", async () => {
      api.state.mockResolvedValue(quiet());
      render(<RaidsteadGame />);
      await waitFor(() => expect(api.wrapped).toHaveBeenCalled());
      fireEvent.click(await screen.findByRole("button", { name: /raidstead.actions.menu/ }));
      expect(screen.queryByRole("button", { name: /raidstead.menu.wrapped/ })).toBeNull();
      expect(screen.queryByRole("dialog", { name: "raidstead.wrapped.title" })).toBeNull();
    });

    it("opens a drafted post with its share card, the community and the three tags", async () => {
      asUser("ann");
      api.state.mockResolvedValue(quiet());
      api.wrapped.mockResolvedValue(totals());
      nav.card.mockResolvedValue("https://images.ecency.com/DQm/season.png");
      render(<RaidsteadGame />);
      const c = await card();
      await act(async () => {
        fireEvent.click(within(c).getByRole("button", { name: /raidstead.report.open/ }));
      });
      await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/publish?com=hive-123456"));
      expect(nav.card).toHaveBeenCalledWith(
        expect.objectContaining({ title: "@ann", rows: expect.any(Array) }),
        "ann",
        expect.any(AbortSignal)
      );
      const [body, title, tags] = nav.writer.mock.calls[0];
      expect(body).toMatch(/^!\[raidstead.wrapped.card-alt\]\(https:\/\/images.ecency.com\/DQm\/season.png\)\n\n/);
      expect(body).toContain("raidstead.wrapped.intro");
      expect(title).toBe("raidstead.wrapped.post-title");
      expect(tags).toEqual(["hive-123456", "raidstead", "ecency"]);
    });

    it("does not open the composer once the card was closed while its image was on its way", async () => {
      asUser("ann");
      api.state.mockResolvedValue(quiet());
      api.wrapped.mockResolvedValue(totals());
      let land: (url: string | null) => void = () => undefined;
      nav.card.mockImplementation(() => new Promise<string | null>((r) => (land = r)));
      render(<RaidsteadGame />);
      const c = await card();
      await act(async () => {
        fireEvent.click(within(c).getByRole("button", { name: /raidstead.report.open/ }));
      });
      const signal = (nav.card.mock.calls[0] as unknown[])[2] as AbortSignal | undefined;
      await act(async () => {
        fireEvent.click(within(c).getByRole("button", { name: "g.close" }));
      });
      expect(signal?.aborted).toBe(true);
      await act(async () => land("https://images.ecency.com/DQm/season.png"));
      expect(nav.push).not.toHaveBeenCalled();
    });
  });

  describe("raid report", () => {
    const openDraft = async () => {
      fireEvent.click(await screen.findByRole("button", { name: /raidstead.actions.menu/ }));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.menu.report/ }));
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /raidstead.report.open/ }));
      });
    };

    it("opens the composer with the body, the community and the three tags", async () => {
      asUser("ann");
      render(<RaidsteadGame />);
      await openDraft();
      await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/publish?com=hive-123456"));
      expect(nav.writer).toHaveBeenCalledTimes(1);
      const [body, title, tags] = nav.writer.mock.calls[0];
      expect(body).toContain("raidstead.report.intro-fighting");
      expect(body).toContain("raidstead.report.outro");
      expect(title).toBe("raidstead.report.post-title");
      expect(tags).toEqual(["hive-123456", "raidstead", "ecency"]);
    });

    it("puts the uploaded share card on top of the draft", async () => {
      asUser("ann");
      nav.card.mockResolvedValue("https://images.ecency.com/DQm/card.png");
      render(<RaidsteadGame />);
      await openDraft();
      await waitFor(() => expect(nav.push).toHaveBeenCalled());
      expect(nav.card).toHaveBeenCalledWith(expect.objectContaining({ kind: "beetle", title: "Ink & Oak" }), "ann", expect.any(AbortSignal));
      expect(nav.writer.mock.calls[0][0]).toMatch(/^!\[raidstead.report.card-alt\]\(https:\/\/images.ecency.com\/DQm\/card.png\)\n\n/);
    });

    it("does not open the composer once the player closed the report while the card was on its way", async () => {
      asUser("ann");
      let land: (url: string | null) => void = () => undefined;
      nav.card.mockImplementation(() => new Promise<string | null>((r) => (land = r)));
      render(<RaidsteadGame />);
      await openDraft();
      expect(nav.card).toHaveBeenCalledTimes(1);
      // the upload is told to stop
      const signal = (nav.card.mock.calls[0] as unknown[])[2] as AbortSignal | undefined;
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "g.close" }));
      });
      expect(signal?.aborted).toBe(true);
      await act(async () => land("https://images.ecency.com/DQm/card.png"));
      expect(nav.writer).not.toHaveBeenCalled();
      expect(nav.push).not.toHaveBeenCalled();
    });

    it("does not open the composer once the report went away with the game session", async () => {
      asUser("ann");
      let land: (url: string | null) => void = () => undefined;
      nav.card.mockImplementation(() => new Promise<string | null>((r) => (land = r)));
      const view = render(<RaidsteadGame />);
      await openDraft();
      const signal = (nav.card.mock.calls[0] as unknown[])[2] as AbortSignal | undefined;
      // ann logs out of Ecency while the card is on its way: the sheet closes with the session
      asUser(null);
      view.rerender(<RaidsteadGame />);
      await waitFor(() => expect(clearSession).toHaveBeenCalled());
      expect(signal?.aborted).toBe(true);
      await act(async () => land("https://images.ecency.com/DQm/card.png"));
      expect(nav.writer).not.toHaveBeenCalled();
      expect(nav.push).not.toHaveBeenCalled();
    });

    it("does not open the composer when a background ask ends the game session during the upload", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        asUser("ann");
        let land: (url: string | null) => void = () => undefined;
        nav.card.mockImplementation(() => new Promise<string | null>((r) => (land = r)));
        render(<RaidsteadGame />);
        await openDraft();
        const signal = (nav.card.mock.calls[0] as unknown[])[2] as AbortSignal | undefined;
        api.state.mockRejectedValue({ status: 401, code: "unauthorized", message: "x" });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(20_500);
        });
        expect(clearSession).toHaveBeenCalled();
        expect(signal?.aborted).toBe(true);
        await act(async () => land("https://images.ecency.com/DQm/card.png"));
        expect(nav.push).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not open the composer for an account the player switched away from", async () => {
      asUser("ann");
      let land: (url: string | null) => void = () => undefined;
      nav.card.mockImplementation(() => new Promise<string | null>((r) => (land = r)));
      const view = render(<RaidsteadGame />);
      await openDraft();
      const signal = (nav.card.mock.calls[0] as unknown[])[2] as AbortSignal | undefined;
      asUser("bob");
      view.rerender(<RaidsteadGame />);
      await act(async () => undefined);
      expect(signal?.aborted).toBe(true);
      await act(async () => land("https://images.ecency.com/DQm/card.png"));
      expect(nav.push).not.toHaveBeenCalled();
    });

    it("still opens the draft, without the card, when the upload fails", async () => {
      asUser("ann");
      nav.card.mockRejectedValue(new Error("upload failed"));
      render(<RaidsteadGame />);
      await openDraft();
      await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/publish?com=hive-123456"));
      expect(nav.writer.mock.calls[0][0]).not.toContain("![");
    });
  });

  describe("alliance of the week", () => {
    const win = (season: number) => ({
      season,
      week: 1,
      winners: {
        medium: { community: "hive-m1", title: "HIVE-M1", league: "medium", killSecs: 72_000, raiders: 9, members: 40 },
        small: { community: "hive-123456", title: "Ink & Oak", league: "small", killSecs: 90_000, raiders: 4, members: 8 }
      }
    });

    it("asks for the week that has finished by the page's calendar", async () => {
      const s = state();
      Object.assign(s.calendar, { week: 2, day: 9 });
      api.state.mockResolvedValue(s);
      asUser("ann");
      render(<RaidsteadGame />);
      await waitFor(() => expect(nav.week).toHaveBeenLastCalledWith("1:1"));
    });

    it("hides an answer for another week than the one that finished (the server catching up)", async () => {
      nav.week.mockReturnValue(win(1));
      const s = state();
      Object.assign(s.calendar, { week: 3, day: 15 });
      api.state.mockResolvedValue(s);
      asUser("ann");
      render(<RaidsteadGame />);
      await waitFor(() => expect(nav.week).toHaveBeenLastCalledWith("1:2"));
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(document.querySelector(".rs-aotw")).toBeNull();
    });

    it("names the player's league's alliance of the week on the raid screen", async () => {
      nav.week.mockReturnValue(win(1));
      const s = state();
      Object.assign(s.calendar, { week: 2, day: 9 });
      (s.alliance as Record<string, unknown>).league = "medium";
      api.state.mockResolvedValue(s);
      asUser("ann");
      render(<RaidsteadGame />);
      await waitFor(() => expect(document.querySelector(".rs-aotw")).not.toBeNull());
      expect(shown("raidstead.aotw.banner")).toEqual({ week: 1, league: "raidstead.profile.leagues.medium", name: "HIVE-M1" });
    });

    it("says so when the player's own alliance won", async () => {
      nav.week.mockReturnValue(win(1));
      const s = state();
      Object.assign(s.calendar, { week: 2, day: 9 });
      api.state.mockResolvedValue(s);
      asUser("ann");
      render(<RaidsteadGame />);
      await waitFor(() => expect(document.querySelector(".rs-aotw")?.textContent).toBe("raidstead.aotw.banner-yours"));
    });

    it("shows none from another season, or when the server cannot say", async () => {
      nav.week.mockReturnValue(win(2));
      asUser("ann");
      const view = render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.menu/ });
      expect(document.querySelector(".rs-aotw")).toBeNull();
      nav.week.mockReturnValue(null);
      view.rerender(<RaidsteadGame />);
      expect(document.querySelector(".rs-aotw")).toBeNull();
    });

    it("names the shown league's alliance of the week in the leaderboard", async () => {
      render(
        <LeaderboardSheet
          season={1}
          league="medium"
          winners={win(1) as never}
          load={async () => []}
          onClose={vi.fn()}
        />
      );
      await waitFor(() => expect(document.querySelector(".rs-aotw")).not.toBeNull());
      expect(shown("raidstead.aotw.board")).toEqual({ week: 1, name: "HIVE-M1" });
      await act(async () => {
        fireEvent.click(screen.getByRole("tab", { name: "raidstead.profile.leagues.large" }));
      });
      expect(document.querySelector(".rs-aotw")).toBeNull();
    });
  });
  describe("season 3 cards", () => {
    const guide = () => screen.queryByRole("region", { name: "raidstead.first-day.title" });
    const comeBack = () => screen.queryByRole("region", { name: "raidstead.come-back.title" });

    it("first-day guide: shows on the first open of a season, skippable, not again, shown next season", async () => {
      localStorage.removeItem("ecency_raidstead_first_day");
      asUser("ann");
      const view = render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(guide()).toBeTruthy();
      for (const k of ["scout", "hit", "return"])
        expect(screen.getByText(`raidstead.first-day.step-${k}`)).toBeTruthy();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "raidstead.first-day.skip" }));
      });
      expect(guide()).toBeNull();
      expect(JSON.parse(localStorage.getItem("ecency_raidstead_first_day")!)).toEqual({ ann: 1 });
      view.unmount();
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(guide()).toBeNull();
    });

    it("first-day guide: shown again once a later season opens", async () => {
      localStorage.setItem("ecency_raidstead_first_day", JSON.stringify({ ann: 1 }));
      const s = state();
      s.calendar.season = 2;
      api.state.mockResolvedValue(s);
      localStorage.setItem("ecency_raidstead_seen_week", JSON.stringify("2-1"));
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(guide()).toBeTruthy();
    });

    it("first-day guide: not for a member who has attacked this season", async () => {
      localStorage.removeItem("ecency_raidstead_first_day");
      const s = state();
      s.member.attackDays = 3;
      api.state.mockResolvedValue(s);
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(guide()).toBeNull();
    });

    it("first-day guide: goes away on skip even when storage refuses to write", async () => {
      localStorage.removeItem("ecency_raidstead_first_day");
      // a season of its own: skips are kept for the whole visit, across specs of this file too
      const s = state();
      s.calendar.season = 5;
      api.state.mockResolvedValue(s);
      localStorage.setItem("ecency_raidstead_seen_week", JSON.stringify("5-1"));
      asUser("ann");
      const view = render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(guide()).toBeTruthy();
      const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("quota");
      });
      try {
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: "raidstead.first-day.skip" }));
        });
        expect(guide()).toBeNull();
      } finally {
        set.mockRestore();
      }
    });

    it("come back card: when energy is 0, says when it refills in the player's own time", async () => {
      const s = state();
      s.member.energy = 0;
      s.calendar.nextDayAt = "2026-12-10T00:00:00.000Z";
      api.state.mockResolvedValue(s);
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(comeBack()).toBeTruthy();
      expect(shown("raidstead.come-back.refill")).toEqual({
        time: refillTime("2026-12-10T00:00:00.000Z", i18next.language || undefined)
      });
      expect(screen.getByText("raidstead.come-back.tomorrow")).toBeTruthy();
    });

    it("come back card: on the last raid day it says the season rests next, not to raid tomorrow", async () => {
      const s = state();
      s.member.energy = 0;
      s.calendar.day = 28;
      s.calendar.nextDayAt = "2026-12-07T00:00:00.000Z";
      api.state.mockResolvedValue(s);
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(comeBack()).toBeTruthy();
      expect(screen.getByText("raidstead.come-back.last")).toBeTruthy();
      expect(screen.queryByText("raidstead.come-back.tomorrow")).toBeNull();
      // raid energy has no use on the quiet days: no refill time
      expect(screen.queryByText("raidstead.come-back.refill")).toBeNull();
    });

    it("come back card: not while energy is left", async () => {
      asUser("ann");
      render(<RaidsteadGame />);
      await screen.findByRole("button", { name: /raidstead.actions.rally/ });
      expect(comeBack()).toBeNull();
    });
  });
});
