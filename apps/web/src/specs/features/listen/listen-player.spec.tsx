import { vi, describe, it, expect, afterEach, beforeEach } from "vitest";
import { cleanup, act, fireEvent, screen, waitFor } from "@testing-library/react";
import { onlineManager, QueryClient } from "@tanstack/react-query";

/*
  The Listen bar on top of a post: hidden for comments and unreadable posts, a login
  prompt for visitors, a confirm-then-unlock flow for readers (Points are spent, so
  never on a single click), the top-up prompt on a 402, and the player once the audio
  is ready, with one chip per language track.
*/

function defaultStatusOptions(author: string, permlink: string, username?: string) {
  return {
    queryKey: ["spec", "listen", author, permlink, username],
    queryFn: async () => status.current,
    enabled: true
  };
}

const { status, mutate, toggleUiProp, toastError, activeUser, ensureValidToken } = vi.hoisted(() => ({
  ensureValidToken: vi.fn(async () => "fresh-token" as string | undefined),
  status: { current: null as any },
  mutate: vi.fn(),
  toggleUiProp: vi.fn(),
  toastError: vi.fn(),
  activeUser: { current: null as any }
}));

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getListenStatusQueryOptions: vi.fn(defaultStatusOptions),
  useListenUnlock: vi.fn(() => ({ mutate, isPending: false })),
  makeIdempotencyKey: vi.fn(() => "key-1234567890")
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual("@/utils")),
  getAccessToken: vi.fn(() => "token"),
  ensureValidToken
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: vi.fn(() => ({ activeUser: activeUser.current }))
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: vi.fn((selector: any) => selector({ toggleUiProp }))
}));
vi.mock("@/features/shared", () => ({ error: toastError, success: vi.fn() }));
vi.mock("@/features/shared/points-topup-cta", () => ({
  PointsTopupCta: ({ required }: { required?: number }) => <div>topup {required}</div>
}));

import {
  ListenPlayer,
  formatTime,
  isUnreadableScript,
  languageName,
  pickTrack,
  preparingMinutes
} from "@/features/listen";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";

const TRACKS = [
  { lang: "es", seconds: 160, url: "https://audio.test/es.m4a" },
  { lang: "en", seconds: 150, url: "https://audio.test/en.m4a" }
];
const LANGS = [
  { lang: "es", share: 0.54, seconds: 160 },
  { lang: "en", share: 0.46, seconds: 150 }
];

function render(entry = mockEntry({ author: "noelyss", permlink: "plaza", body: "word ".repeat(300) })) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithQueryClient(<ListenPlayer entry={entry} />, { queryClient });
}

describe("ListenPlayer", () => {
  beforeEach(async () => {
    const { getListenStatusQueryOptions } = await import("@ecency/sdk");
    vi.mocked(getListenStatusQueryOptions).mockImplementation(defaultStatusOptions as any);
    mutate.mockReset();
    toggleUiProp.mockReset();
    toastError.mockReset();
    activeUser.current = null;
    ensureValidToken.mockReset();
    ensureValidToken.mockImplementation(async () => "fresh-token");
    status.current = { cost: 50, unlocked: false, status: "none", languages: [] };
  });

  it("renders nothing for a comment", async () => {
    const { container } = render(mockEntry({ parent_author: "someone", body: "hi" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector(".listen-bar")).toBeNull();
  });

  it("renders nothing when the post's language has no voice", async () => {
    activeUser.current = { username: "alice" };
    status.current = { cost: 50, unlocked: false, status: "unsupported", languages: [] };
    const { container } = render();
    // The bar is drawn at once and leaves when the status arrives: wait for that, not
    // a fixed delay (a busy CI runner took longer than 20 ms and failed the build).
    await waitFor(() => expect(container.querySelector(".listen-bar")).toBeNull());
  });

  it("asks a visitor to log in", async () => {
    render();
    fireEvent.click(await screen.findByText("listen.login"));
    expect(toggleUiProp).toHaveBeenCalledWith("login");
  });

  it("draws the bar for a visitor at once, and asks for the status only once the page is idle", async () => {
    const statusFn = vi.fn(async () => status.current);
    const { getListenStatusQueryOptions } = await import("@ecency/sdk");
    vi.mocked(getListenStatusQueryOptions).mockImplementation(((author: string, permlink: string) => ({
      queryKey: ["spec", "listen", author, permlink],
      queryFn: statusFn,
      enabled: true
    })) as any);
    const { container } = render();
    // first render, before any effect or query: crawlers and the first paint see it
    expect(container.querySelector(".listen-bar")).not.toBeNull();
    expect(container.querySelector(".listen-bar")!.hasAttribute("data-nosnippet")).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    expect(statusFn).not.toHaveBeenCalled();
    await waitFor(() => expect(statusFn).toHaveBeenCalledTimes(1), { timeout: 3000 });
  });

  it("hides a visitor's bar once the post is known to be unsupported", async () => {
    status.current = { cost: 50, unlocked: false, status: "unsupported", languages: [] };
    const { container } = render();
    expect(container.querySelector(".listen-bar")).not.toBeNull();
    await waitFor(() => expect(container.querySelector(".listen-bar")).toBeNull(), { timeout: 3000 });
  });

  it("does not offer a post in a script the voice cannot read until the server finds a voice", async () => {
    activeUser.current = { username: "alice" };
    const thai = mockEntry({ author: "noelyss", permlink: "plaza", body: "สวัสดีครับ ".repeat(200) });
    status.current = new Promise(() => undefined); // not answered yet
    const first = render(thai);
    expect(first.container.querySelector(".listen-bar")).toBeNull();
    first.unmount();

    // the guess never stops the request, and an analysis with a supported track wins
    status.current = { cost: 50, unlocked: false, status: "none", languages: [{ lang: "en", share: 0.4, seconds: 90 }] };
    const { container } = render(thai);
    await waitFor(() => expect(container.querySelector(".listen-bar")).not.toBeNull());
  });

  it("keeps the bar in place while a reader's status loads", async () => {
    activeUser.current = { username: "alice" };
    status.current = new Promise(() => undefined); // never answers
    const { container } = render();
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector(".listen-bar")).not.toBeNull();
    expect(container.querySelector("[aria-busy='true']")).not.toBeNull();
    expect(screen.queryByText("listen.unlock")).toBeNull();
    expect(screen.queryByText("listen.login")).toBeNull();
  });

  it("names the languages before unlock", async () => {
    activeUser.current = { username: "alice" };
    status.current = { cost: 50, unlocked: false, status: "none", languages: LANGS };
    render();
    expect(await screen.findByText(/Spanish \+ English/)).toBeTruthy();
  });

  it("confirms before spending, then unlocks with the key and a fresh token", async () => {
    activeUser.current = { username: "alice" };
    render();
    fireEvent.click(await screen.findByText("listen.unlock"));
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByText("listen.confirm")).toBeTruthy();
    fireEvent.click(screen.getByText("g.confirm"));
    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1));
    expect(mutate.mock.calls[0][0]).toMatchObject({
      author: "noelyss",
      permlink: "plaza",
      idempotency_key: "key-1234567890",
      code: "fresh-token"
    });
  });

  it("offers a top-up when the reader is short of Points", async () => {
    activeUser.current = { username: "alice" };
    mutate.mockImplementation((_params, { onError }) =>
      onError(Object.assign(new Error("402"), { status: 402, data: { required: 50, available: 10 } }))
    );
    render();
    fireEvent.click(await screen.findByText("listen.unlock"));
    fireEvent.click(screen.getByText("g.confirm"));
    expect(await screen.findByText("topup 50")).toBeTruthy();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("lets the reader try again after topping up", async () => {
    activeUser.current = { username: "alice" };
    mutate.mockImplementationOnce((_params, { onError }) =>
      onError(Object.assign(new Error("402"), { status: 402, data: { required: 50, available: 10 } }))
    );
    render();
    fireEvent.click(await screen.findByText("listen.unlock"));
    fireEvent.click(screen.getByText("g.confirm"));
    fireEvent.click(await screen.findByText("listen.retry"));
    fireEvent.click(screen.getByText("g.confirm"));
    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(2));
  });

  it("says so when the post is not for sale, and does not offer it again", async () => {
    activeUser.current = { username: "alice" };
    mutate.mockImplementation((_params, { onError }) =>
      onError(Object.assign(new Error("422"), { status: 422, data: { reason: "speech_error" } }))
    );
    render();
    fireEvent.click(await screen.findByText("listen.unlock"));
    fireEvent.click(screen.getByText("g.confirm"));
    expect(await screen.findByText("listen.unavailable")).toBeTruthy();
    expect(screen.queryByText("listen.unlock")).toBeNull();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("does not unlock twice on a double click, nor without a token", async () => {
    activeUser.current = { username: "alice" };
    let release: (v: string | undefined) => void = () => undefined;
    ensureValidToken.mockImplementation(async () => "fresh-token");
    render();
    fireEvent.click(await screen.findByText("listen.unlock"));
    ensureValidToken.mockImplementation(() => new Promise((r) => (release = r)));
    const confirm = screen.getByText("g.confirm");
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    release(undefined);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("listen.login-again"));
    expect(ensureValidToken).toHaveBeenCalledTimes(2); // mount + one click
    expect(mutate).not.toHaveBeenCalled();
  });

  it("refreshes the token before renewing an expired audio URL", async () => {
    activeUser.current = { username: "alice" };
    status.current = { cost: 50, unlocked: true, status: "ready", languages: LANGS, tracks: TRACKS };
    const { getListenStatusQueryOptions } = await import("@ecency/sdk");
    const { container } = render();
    await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
    ensureValidToken.mockImplementation(async () => "renewed-token");
    fireEvent.error(container.querySelector("audio")!);
    await waitFor(() =>
      expect(vi.mocked(getListenStatusQueryOptions)).toHaveBeenCalledWith(
        "noelyss",
        "plaza",
        "alice",
        "renewed-token",
        expect.anything()
      )
    );
  });

  it("keeps the unlocked player when the token cannot be renewed", async () => {
    activeUser.current = { username: "alice" };
    status.current = { cost: 50, unlocked: true, status: "ready", languages: LANGS, tracks: TRACKS };
    const { getListenStatusQueryOptions } = await import("@ecency/sdk");
    const { container } = render();
    await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
    vi.mocked(getListenStatusQueryOptions).mockClear();
    ensureValidToken.mockImplementation(async () => undefined);
    fireEvent.error(container.querySelector("audio")!);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("listen.login-again"));
    // no anonymous refetch: it would answer "locked" and drop the player
    expect(vi.mocked(getListenStatusQueryOptions).mock.calls.some((c) => c[3] === undefined)).toBe(false);
    expect(container.querySelector("audio")).not.toBeNull();
  });

  it("shows progress while the audio is being made", async () => {
    activeUser.current = { username: "alice" };
    status.current = { cost: 50, unlocked: true, status: "preparing", languages: LANGS };
    render();
    // the post was analysed, so the wait is estimated from its length
    expect(await screen.findByText("listen.preparing-eta")).toBeTruthy();
    expect(screen.queryByText("listen.unlock")).toBeNull();
  });

  it("shows the place in line, then the percentage the server reports", async () => {
    activeUser.current = { username: "alice" };
    status.current = { cost: 50, unlocked: true, status: "preparing", languages: LANGS, queued_ahead: 2, progress: 0 };
    const first = render();
    expect(await screen.findByText("listen.waiting")).toBeTruthy();
    expect(first.container.querySelector("[role='progressbar']")).toBeNull();
    first.unmount();

    status.current = { cost: 50, unlocked: true, status: "preparing", languages: LANGS, queued_ahead: 0, progress: 0.426 };
    const { container } = render();
    expect(await screen.findByText("listen.preparing-progress")).toBeTruthy();
    expect(container.querySelector("[role='progressbar']")!.getAttribute("aria-valuenow")).toBe("43");
  });

  it("shows a job that is next in line as queued, not as being made", async () => {
    activeUser.current = { username: "alice" };
    status.current = { cost: 50, unlocked: true, status: "preparing", languages: LANGS, queued_ahead: 0, progress: 0 };
    render();
    expect(await screen.findByText("listen.next-in-line")).toBeTruthy();
    expect(screen.queryByText("listen.preparing-eta")).toBeNull();
  });

  it("estimates the wait when the server reports no queue or progress", async () => {
    activeUser.current = { username: "alice" };
    status.current = { cost: 50, unlocked: true, status: "preparing", languages: LANGS };
    render();
    expect(await screen.findByText("listen.preparing-eta")).toBeTruthy();
  });

  it("never shows 100% before the audio is ready", async () => {
    activeUser.current = { username: "alice" };
    status.current = { cost: 50, unlocked: true, status: "preparing", languages: LANGS, progress: 1 };
    const { container } = render();
    await waitFor(() => expect(container.querySelector("[role='progressbar']")).not.toBeNull());
    expect(container.querySelector("[role='progressbar']")!.getAttribute("aria-valuenow")).toBe("99");
  });

  it("cycles the speed up to 2.5x and back", async () => {
    activeUser.current = { username: "alice" };
    status.current = { cost: 50, unlocked: true, status: "ready", languages: LANGS, tracks: TRACKS };
    const { container } = render();
    await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
    const button = screen.getByLabelText("listen.speed");
    const seen = [button.textContent];
    for (let i = 0; i < 6; i++) {
      fireEvent.click(button);
      seen.push(button.textContent);
    }
    expect(seen).toEqual(["1x", "1.25x", "1.5x", "1.75x", "2x", "2.5x", "1x"]);
    expect(container.querySelector("audio")!.playbackRate).toBe(1);
  });

  it("plays the ready track and switches language", async () => {
    activeUser.current = { username: "alice" };
    status.current = { cost: 50, unlocked: true, status: "ready", languages: LANGS, tracks: TRACKS };
    const { container } = render();
    await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
    // the i18next mock reports an English UI, which has a track
    expect(container.querySelector("audio")!.getAttribute("src")).toBe("https://audio.test/en.m4a");
    fireEvent.click(screen.getByText("Spanish"));
    expect(container.querySelector("audio")!.getAttribute("src")).toBe("https://audio.test/es.m4a");
    expect(screen.getByText("Spanish").getAttribute("aria-pressed")).toBe("true");
  });
});

// Each reading of the status signs new addresses, and each address works for a limited time.
describe("the address of the audio", () => {
  let reads = 0;
  let paused = true;
  const play = vi.fn(async () => undefined);

  beforeEach(async () => {
    const { getListenStatusQueryOptions } = await import("@ecency/sdk");
    reads = 0;
    vi.mocked(getListenStatusQueryOptions).mockImplementation(((author: string, permlink: string) => ({
      queryKey: ["spec", "listen", author, permlink],
      queryFn: async () => {
        reads += 1;
        const tracks = TRACKS.map((t) => ({ ...t, url: `${t.url}?${reads}` }));
        return { cost: 50, unlocked: true, status: "ready", languages: LANGS, tracks };
      },
      enabled: true
    })) as any);
    activeUser.current = { username: "alice" };
    ensureValidToken.mockReset().mockImplementation(async () => "fresh-token");
    toastError.mockReset();
    paused = true;
    play.mockClear();
    vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(() => paused);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLElement) {
      paused = true;
      fireEvent.pause(this);
    });
  });
  afterEach(() => {
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
  });

  /** The player at `seconds` of the audio, playing. */
  const listenTo = async (seconds: number) => {
    const { container } = render();
    await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
    const audio = container.querySelector("audio")!;
    let at = 0;
    Object.defineProperty(audio, "currentTime", { get: () => at, set: (value) => void (at = value) });
    const moveTo = (value: number) => {
      at = value;
      fireEvent.timeUpdate(audio);
    };
    paused = false;
    fireEvent.play(audio);
    moveTo(seconds);
    // What a browser does with a new address: it stops, stands at the start, and loads.
    const address = () => audio.getAttribute("src");
    const loads = async (expected: string) => {
      await waitFor(() => expect(address()).toBe(expected));
      paused = true;
      moveTo(0);
    };
    return { audio, address, loads };
  };
  const reconnect = async () => {
    const before = reads;
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(reads).toBe(before + 1));
    await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
  };
  const EN = "https://audio.test/en.m4a";

  it("stays the same while the audio is good, also after the connection was lost", async () => {
    const { audio, address } = await listenTo(70);
    await reconnect();
    expect(address()).toBe(`${EN}?1`);
    expect(audio.currentTime).toBe(70);
  });

  it("is renewed when it does not work any more, and the audio goes on where it was", async () => {
    const { audio, loads } = await listenTo(70);
    fireEvent.error(audio);
    await loads(`${EN}?2`);
    fireEvent.loadedMetadata(audio);
    expect(audio.currentTime).toBe(70);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("keeps the place when the one read after the loss is too old as well", async () => {
    const { audio, loads } = await listenTo(70);
    await reconnect();
    fireEvent.error(audio);
    await loads(`${EN}?2`);
    expect(reads).toBe(2);
    fireEvent.error(audio);
    await loads(`${EN}?3`);
    fireEvent.loadedMetadata(audio);
    expect(audio.currentTime).toBe(70);
  });

  it("is taken from the next reading when it could not be renewed at once", async () => {
    const { audio, address, loads } = await listenTo(70);
    ensureValidToken.mockImplementation(async () => undefined);
    fireEvent.error(audio);
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(address()).toBe(`${EN}?1`);
    await reconnect();
    await loads(`${EN}?2`);
    fireEvent.loadedMetadata(audio);
    expect(audio.currentTime).toBe(70);
  });

  it("does not start the audio by itself when it was paused in the meantime", async () => {
    const { audio, loads } = await listenTo(70);
    ensureValidToken.mockImplementation(async () => undefined);
    fireEvent.error(audio);
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    fireEvent.click(screen.getByLabelText("g.pause"));
    await reconnect();
    await loads(`${EN}?2`);
    fireEvent.loadedMetadata(audio);
    expect(audio.currentTime).toBe(70);
    expect(play).not.toHaveBeenCalled();
  });

  it("does not start it after play and pause either, while the new address is on its way", async () => {
    const { audio, loads } = await listenTo(70);
    ensureValidToken.mockImplementation(async () => undefined);
    fireEvent.error(audio);
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    fireEvent.click(screen.getByLabelText("g.pause"));
    fireEvent.click(screen.getByLabelText("g.play"));
    fireEvent.click(screen.getByLabelText("g.pause"));
    expect(screen.getByLabelText("g.play")).toBeTruthy();
    await reconnect();
    await loads(`${EN}?2`);
    fireEvent.loadedMetadata(audio);
    expect(play).not.toHaveBeenCalled();
  });

  it("is asked for again by the play key of the device too", async () => {
    const keys: Record<string, (() => void) | null> = {};
    const setActionHandler = (key: string, act: (() => void) | null) => void (keys[key] = act);
    vi.stubGlobal("MediaMetadata", class {});
    Object.defineProperty(navigator, "mediaSession", {
      configurable: true,
      value: { setActionHandler }
    });
    try {
      const { audio, loads } = await listenTo(70);
      ensureValidToken.mockImplementationOnce(async () => undefined);
      fireEvent.error(audio);
      await waitFor(() => expect(toastError).toHaveBeenCalled());
      act(() => void keys.pause!());
      expect(screen.getByLabelText("g.play")).toBeTruthy();
      act(() => void keys.play!());
      await loads(`${EN}?2`);
      fireEvent.loadedMetadata(audio);
      expect([audio.currentTime, play.mock.calls.length]).toEqual([70, 1]);
    } finally {
      cleanup();
      Reflect.deleteProperty(navigator, "mediaSession");
      vi.unstubAllGlobals();
    }
  });

  it("is asked for again by the play button, as often as the reader comes back", async () => {
    const { audio, address, loads } = await listenTo(70);
    for (let i = 2; i < 5; i++) {
      fireEvent.error(audio);
      await loads(`${EN}?${i}`);
    }
    // Three in a row did not work: it does not ask on by itself.
    fireEvent.error(audio);
    await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
    expect(address()).toBe(`${EN}?4`);

    fireEvent.pause(audio);
    fireEvent.click(screen.getByLabelText("g.play"));
    await loads(`${EN}?5`);
    fireEvent.loadedMetadata(audio);
    expect(audio.currentTime).toBe(70);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("is that of the post on the page", async () => {
    const post = (permlink: string) => (
      <ListenPlayer entry={mockEntry({ author: "noelyss", permlink, body: "word ".repeat(300) })} />
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const { container, rerender } = renderWithQueryClient(post("plaza"), { queryClient });
    const address = () => container.querySelector("audio")?.getAttribute("src");
    await waitFor(() => expect(address()).toBe(`${EN}?1`));
    rerender(post("market"));
    await waitFor(() => expect(address()).toBe(`${EN}?2`));
    rerender(post("plaza"));
    await waitFor(() => expect(address()).toBe(`${EN}?1`));
  });

  it("of another language is the newest one, and starts at its beginning", async () => {
    const { audio, loads } = await listenTo(70);
    await reconnect();
    fireEvent.click(screen.getByText("Spanish"));
    await loads("https://audio.test/es.m4a?2");
    fireEvent.error(audio);
    await loads("https://audio.test/es.m4a?3");
    fireEvent.loadedMetadata(audio);
    expect(audio.currentTime).toBe(0);
    expect(play).toHaveBeenCalledTimes(1);
  });
});

describe("listen helpers", () => {
  it("tells unreadable scripts from supported ones", () => {
    expect(isUnreadableScript("สวัสดีครับ ทุกคน วันนี้อากาศดีมาก")).toBe(true); // Thai
    expect(isUnreadableScript("今天天气很好，我们去公园散步吧。")).toBe(true); // Chinese
    expect(isUnreadableScript("שלום לכולם, היום יום יפה")).toBe(true); // Hebrew
    expect(isUnreadableScript("今日はとても良い天気ですね。公園に行きましょう。")).toBe(false); // Japanese
    // kanji-heavy Japanese: the kana are what tell it from Chinese
    expect(isUnreadableScript("東京都庁舎の展望室見学報告。新宿駅西口から徒歩十分、入場無料です。")).toBe(false);
    // 27 kanji and a single kana is still Japanese
    expect(isUnreadableScript("東京都庁舎展望室見学報告新宿駅西口徒歩十分入場無料営業時間午前九時の")).toBe(false);
    expect(isUnreadableScript("오늘 날씨가 정말 좋네요")).toBe(false); // Korean
    expect(isUnreadableScript("Hola a todos, hoy es un buen día")).toBe(false);
    expect(isUnreadableScript("مرحبا بالجميع")).toBe(false); // Arabic: left to the server
    expect(isUnreadableScript("Great trip ![](https://images.ecency.com/漢字.png) 很好")).toBe(false);
    expect(isUnreadableScript("")).toBe(false);
  });

  it("prefers the interface language, else the main track", () => {
    expect(pickTrack(TRACKS, "en-US")?.lang).toBe("en");
    expect(pickTrack(TRACKS, "de")?.lang).toBe("es");
  });

  it("estimates the generation wait from the audio length", () => {
    // the first bilingual post: 201 s + 171 s of audio, made in 87 s
    expect(preparingMinutes([{ seconds: 201 }, { seconds: 171 }])).toBe(2);
    expect(preparingMinutes([{ seconds: 2700 }])).toBe(14); // the longest posts
    expect(preparingMinutes([{ seconds: 30 }])).toBe(1);
    expect(preparingMinutes([])).toBe(1);
  });

  it("formats time", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(65.9)).toBe("1:05");
    expect(formatTime(Number.NaN)).toBe("0:00");
  });

  it("names languages", () => {
    expect(languageName("es", "en")).toBe("Spanish");
    expect(languageName("xx-invalid-!!", "en")).toBe("XX-INVALID-!!");
  });
});
