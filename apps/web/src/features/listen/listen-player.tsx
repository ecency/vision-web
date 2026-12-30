"use client";

import { useGlobalStore } from "@/core/global-store";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { Entry } from "@/entities";
import { error } from "@/features/shared";
import { PointsTopupCta } from "@/features/shared/points-topup-cta";
import { countPostWords, ensureValidToken } from "@/utils";
import {
  getListenStatusQueryOptions,
  makeIdempotencyKey,
  useListenUnlock,
  type ListenStatus,
  type ListenTrack
} from "@ecency/sdk";
import { Button } from "@ui/button";
import { Spinner } from "@ui/spinner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { UilHeadphones, UilPause, UilPlay } from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLatest } from "react-use";

// Speech pace for the estimate shown before the post has been analysed.
const SPOKEN_WORDS_PER_MINUTE = 150;
const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 2.5];
// Generation takes about a quarter of the audio's length (measured 0.27 on the worker),
// rounded up a little so the estimate is not beaten by the wait.
const GENERATION_PER_AUDIO_SECOND = 0.3;

/** Minutes the audio of these languages takes to generate, at least one. */
export function preparingMinutes(languages: { seconds: number }[]): number {
  const audio = languages.reduce((sum, l) => sum + l.seconds, 0);
  return Math.max(1, Math.round((audio * GENERATION_PER_AUDIO_SECOND) / 60));
}
const MAX_URL_REFRESHES = 3;
// A visitor's status waits for an idle page, so it never competes with the post itself.
const VISITOR_STATUS_DELAY_MS = 1500;

// Scripts of languages the voice cannot read. A post written mostly in one of them is
// known to be unsupported from its text alone, without asking the server.
const UNSUPPORTED_SCRIPTS = [/\p{Script=Thai}/gu, /\p{Script=Bengali}/gu, /\p{Script=Hebrew}/gu,
  /\p{Script=Tamil}/gu, /\p{Script=Telugu}/gu];
const HAN = /\p{Script=Han}/gu;
// Japanese and Korean are supported and also use Han characters. Any kana or hangul marks
// them (Chinese text has none), so kanji-heavy Japanese is never taken for Chinese.
const KANA_HANGUL = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const LETTER = /\p{L}/gu;

interface Props {
  entry: Entry;
}

export function languageName(code: string, locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: "language" }).of(code);
    return name ? name.charAt(0).toUpperCase() + name.slice(1) : code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The reader's interface language if the post has a track in it, else the main one. */
export function pickTrack(tracks: ListenTrack[], uiLanguage: string): ListenTrack | undefined {
  const ui = uiLanguage.split("-")[0];
  return tracks.find((t) => t.lang === ui) ?? tracks[0];
}

const count = (text: string, re: RegExp) => text.match(re)?.length ?? 0;

/**
 * True when most of a post's letters are in a script the voice cannot read (Thai,
 * Bengali, Hebrew, Tamil, Telugu, or Chinese). Links and image markup are left out
 * first. Latin and Arabic script posts are left to the server's language detection.
 * Only a first guess: the server's analysis overrides it either way.
 */
export function isUnreadableScript(body: string): boolean {
  const text = body.replace(/!?\[[^\]]*\]\([^)]*\)/g, " ").replace(/https?:\/\/\S+/g, " ");
  const letters = count(text, LETTER);
  if (letters === 0) return false;
  const unsupported = UNSUPPORTED_SCRIPTS.reduce((n, re) => n + count(text, re), 0);
  const kanaHangul = count(text, KANA_HANGUL);
  const chinese = kanaHangul > 0 ? 0 : count(text, HAN);
  return (unsupported + chinese) / letters > 0.5;
}

/**
 * Natural-voice audio of a post, on top of its body. Readers unlock it once with
 * Points; the audio is generated server-side and cached, so later readers of the same
 * post get it at once. Hidden for comments and for posts in a language without a voice.
 *
 * Post pages are what crawlers and most visitors load, so the bar costs them nothing:
 * it is in the server HTML from the first paint (no layout shift when it fills in),
 * a post in a script the voice cannot read does not show it until the server finds a
 * supported language in it (the status is still asked for), a visitor's status is only
 * asked for once the page is idle (it can still hide the bar for a post already found
 * unsupported), and `data-nosnippet` keeps it out of search snippets.
 */
export function ListenPlayer({ entry }: Props) {
  const isComment = !!entry.parent_author;
  const unreadable = useMemo(() => isUnreadableScript(entry.body ?? ""), [entry.body]);
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIdle(true), VISITOR_STATUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;
  const toggleUiProp = useGlobalStore((s) => s.toggleUiProp);
  const queryClient = useQueryClient();

  // Resolve a valid token before asking: a stale one is a 401, which would hide the bar.
  const [token, setToken] = useState<{ username?: string; value?: string }>();
  useEffect(() => {
    let cancelled = false;
    if (!username) {
      setToken({});
      return;
    }
    ensureValidToken(username)
      .then((value) => !cancelled && setToken({ username, value }))
      .catch(() => !cancelled && setToken({ username }));
    return () => {
      cancelled = true;
    };
  }, [username]);
  const tokenReady = token !== undefined && token.username === username;

  const statusOptions = getListenStatusQueryOptions(
    entry.author,
    entry.permlink,
    username,
    token?.value,
    entry.updated
  );
  const { data: status } = useQuery({
    ...statusOptions,
    enabled: !isComment && (!!username || idle) && tokenReady && statusOptions.enabled !== false
  });

  const unlock = useListenUnlock(username, token?.value);
  const keyRef = useRef<string | undefined>(undefined);
  const [confirming, setConfirming] = useState(false);
  const [shortfall, setShortfall] = useState<{ required?: number; available?: number }>();
  // The server refused to make audio of this post for now, and took no Points.
  const [refused, setRefused] = useState(false);
  // Covers the token refresh before mutate starts, when isPending is still false.
  // A ref, not only state: two clicks in one tick would both read stale state.
  const startingRef = useRef(false);
  const [starting, setStarting] = useState(false);
  const busy = starting || unlock.isPending;

  const onUnlock = useCallback(async () => {
    if (!username || startingRef.current || unlock.isPending) return;
    startingRef.current = true;
    setStarting(true);
    // Reused until the outcome is known, so a retry after a lost answer is a replay.
    keyRef.current ??= makeIdempotencyKey();
    let code: string | undefined;
    try {
      code = await ensureValidToken(username);
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
    if (!code) {
      // No usable token: the request would be a 401. Ask for a fresh login instead.
      error(i18next.t("listen.login-again"));
      return;
    }
    unlock.mutate(
      {
        author: entry.author,
        permlink: entry.permlink,
        updated: entry.updated,
        idempotency_key: keyRef.current,
        code
      },
      {
        onSuccess: () => {
          keyRef.current = undefined;
          setConfirming(false);
        },
        onError: (err) => {
          const { status: code, data } = err as Error & {
            status?: number;
            data?: { required?: number; available?: number };
          };
          // A definite answer: the next attempt is a new request.
          if (code && code >= 400 && code < 500) keyRef.current = undefined;
          setConfirming(false);
          if (code === 402) {
            setShortfall({ required: data?.required, available: data?.available });
          } else if (code === 422) {
            setRefused(true);
          } else {
            error(i18next.t("listen.unlock-failed"));
          }
        }
      }
    );
  }, [username, unlock, entry.author, entry.permlink, entry.updated]);

  const estimateMinutes = useMemo(
    () => Math.max(1, Math.round(countPostWords(entry.body) / SPOKEN_WORDS_PER_MINUTE)),
    [entry.body]
  );

  // The text-only guess holds until the server has analysed the post.
  const analysedSupported = !!status && status.status !== "unsupported" && status.languages.length > 0;
  if (isComment || status?.status === "unsupported" || (unreadable && !analysedSupported)) {
    return null;
  }
  // Until the status arrives, the bar is drawn from the post alone, at its final height.
  const loading = !!username && !status;
  const view = status ?? { cost: 0, unlocked: false, status: "none" as const, languages: [] };

  const locale = i18next.language || "en";
  const languages = view.languages.map((l) => languageName(l.lang, locale)).join(" + ");
  const minutes = view.languages.length
    ? Math.max(1, Math.round(Math.max(...view.languages.map((l) => l.seconds)) / 60))
    : estimateMinutes;

  const tracks = view.unlocked && view.status === "ready" ? status?.tracks ?? [] : [];
  if (tracks.length > 0) {
    return (
      <ListenAudio
        key={`${entry.author}/${entry.permlink}`}
        entry={entry}
        tracks={tracks}
        locale={locale}
        onExpired={async () => {
          // The page may have outlived the access token as well as the signed URL:
          // refresh it first, and refetch with it, or the renewal is a 401.
          const value = username ? await ensureValidToken(username).catch(() => undefined) : undefined;
          if (username && !value) {
            // Without a token the refetch would be anonymous and drop the unlocked state.
            error(i18next.t("listen.login-again"));
            return;
          }
          setToken({ username, value });
          await queryClient.fetchQuery({
            ...getListenStatusQueryOptions(entry.author, entry.permlink, username, value, entry.updated),
            staleTime: 0
          });
        }}
      />
    );
  }

  const preparing = view.unlocked && (view.status === "preparing" || view.status === "analyzing");

  return (
    <div data-nosnippet="" className="listen-bar flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[--border-color] px-3 py-2 mb-3 text-sm">
      <UilHeadphones className="size-5 text-blue-dark-sky shrink-0" aria-hidden={true} />
      <div className="flex-1 min-w-[10rem]">
        <div className="font-semibold">{i18next.t("listen.title")}</div>
        <div className="opacity-60">
          {languages ? `${languages} · ` : ""}
          {i18next.t("listen.minutes", { n: minutes })}
          {view.status === "failed" && !view.unlocked && ` · ${i18next.t("listen.failed-refunded")}`}
        </div>
      </div>

      {preparing && <PreparingState status={view} />}

      {loading && (
        <Button size="sm" disabled={true} aria-busy={true}>
          <Spinner className="size-4" />
        </Button>
      )}

      {!preparing && !username && (
        <Button size="sm" onClick={() => toggleUiProp("login")}>
          {i18next.t("listen.login")}
        </Button>
      )}

      {refused && !view.unlocked && (
        <span className="opacity-75">{i18next.t("listen.unavailable")}</span>
      )}

      {!preparing && !loading && username && !view.unlocked && !confirming && !shortfall && !refused && (
        <Button size="sm" onClick={() => setConfirming(true)}>
          {i18next.t("listen.unlock", { n: view.cost })}
        </Button>
      )}

      {!preparing && !loading && username && !view.unlocked && confirming && (
        <div className="flex items-center gap-2">
          <span className="opacity-75">{i18next.t("listen.confirm", { n: view.cost })}</span>
          <Button size="sm" disabled={busy} onClick={onUnlock}>
            {busy ? <Spinner className="size-4" /> : i18next.t("g.confirm")}
          </Button>
          <Button size="sm" appearance="gray" disabled={busy} onClick={() => setConfirming(false)}>
            {i18next.t("g.cancel")}
          </Button>
        </div>
      )}

      {!preparing && !loading && username && !view.unlocked && shortfall && !confirming && (
        <div className="flex items-center gap-2">
          <span className="opacity-75">{i18next.t("listen.not-enough", { n: view.cost })}</span>
          <PointsTopupCta required={shortfall.required} available={shortfall.available} />
          {/* The top-up opens in a new tab; coming back, the reader can try again here. */}
          <Button
            size="sm"
            appearance="gray"
            onClick={() => {
              setShortfall(undefined);
              setConfirming(true);
            }}
          >
            {i18next.t("listen.retry")}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Where the audio is. The server keeps the progress, so a reader who reloads sees the
 * same percentage rather than a restart: waiting in line, then a percentage once the
 * worker reports one, and before that an estimate from the post's length.
 */
function PreparingState({ status }: { status: ListenStatus }) {
  // Present only while the job waits for the worker; 0 means it is next.
  const queued = typeof status.queued_ahead === "number";
  const ahead = status.queued_ahead ?? 0;
  const progress = status.progress ?? 0;
  // The server only reports progress once the worker holds the job, never while queued.
  if (progress > 0) {
    const percent = Math.min(99, Math.round(progress * 100));
    return (
      <div className="flex items-center gap-2 opacity-75" role="status">
        <div
          className="h-1.5 w-24 rounded-full bg-[--border-color] overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label={i18next.t("listen.preparing")}
        >
          <div className="h-full bg-blue-dark-sky transition-[width] duration-1000" style={{ width: `${percent}%` }} />
        </div>
        <span className="tabular-nums">{i18next.t("listen.preparing-progress", { n: percent })}</span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 opacity-75" role="status">
      <Spinner className="size-4" />
      {queued
        ? ahead > 0
          ? i18next.t("listen.waiting", { n: ahead })
          : i18next.t("listen.next-in-line")
        : status.languages.length
          ? i18next.t("listen.preparing-eta", { n: preparingMinutes(status.languages) })
          : i18next.t("listen.preparing")}
    </div>
  );
}

interface AudioProps {
  entry: Entry;
  tracks: ListenTrack[];
  locale: string;
  onExpired: () => Promise<void> | void;
}

function ListenAudio({ entry, tracks, locale, onExpired }: AudioProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [lang, setLang] = useState(() => pickTrack(tracks, locale)?.lang);
  const track = tracks.find((t) => t.lang === lang) ?? tracks[0];
  // What the element plays. Each reading of the status signs new addresses (one runs when the
  // connection is back), and a new address sets the audio back to its start: it is taken only for
  // another track, or when this one does not work any more.
  const [source, setSource] = useState(track);
  const [isBroken, setIsBroken] = useState(false);
  if (source.url !== track.url && (isBroken || source.lang !== track.lang)) {
    setSource(track);
    setIsBroken(false);
  }
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(track.seconds);
  const [speed, setSpeed] = useState(1);
  // Where to resume after the source changes: a refreshed URL, or a switched track.
  const resumeRef = useRef<{ at: number; play: boolean } | null>(null);
  // Bounds URL refreshes, so an object that is really gone cannot loop forever.
  const refreshesRef = useRef(0);
  const renew = () => {
    refreshesRef.current += 1;
    Promise.resolve(onExpired()).catch(() => undefined);
  };

  const play = () => {
    // The reader asks for it, so its address may be renewed again.
    refreshesRef.current = 0;
    if (isBroken && resumeRef.current) {
      resumeRef.current.play = true;
      setPlaying(true);
      renew();
    } else {
      audioRef.current?.play().catch(() => setPlaying(false));
    }
  };
  const pause = () => {
    // Also while a new address is on its way, when the element itself stands still.
    if (resumeRef.current) resumeRef.current.play = false;
    setPlaying(false);
    audioRef.current?.pause();
  };
  const controls = useLatest({ play, pause });

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: entry.title,
      artist: `@${entry.author}`,
      album: "Ecency"
    });
    const audio = audioRef.current;
    navigator.mediaSession.setActionHandler("play", () => controls.current.play());
    navigator.mediaSession.setActionHandler("pause", () => controls.current.pause());
    navigator.mediaSession.setActionHandler("seekbackward", () => {
      if (audio) audio.currentTime = Math.max(0, audio.currentTime - 15);
    });
    navigator.mediaSession.setActionHandler("seekforward", () => {
      if (audio) audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 15);
    });
    return () => {
      for (const action of ["play", "pause", "seekbackward", "seekforward"] as MediaSessionAction[]) {
        navigator.mediaSession.setActionHandler(action, null);
      }
    };
  }, [entry.title, entry.author, controls]);

  return (
    <div data-nosnippet="" className="listen-bar flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[--border-color] px-3 py-2 mb-3 text-sm">
      <audio
        ref={audioRef}
        src={source.url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false);
          // Paused while a new address is on its way: that one must not start it again.
          if (isBroken && resumeRef.current) resumeRef.current.play = false;
        }}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const audio = e.currentTarget;
          if (Number.isFinite(audio.duration)) setDuration(audio.duration);
          audio.playbackRate = speed;
          const resume = resumeRef.current;
          if (resume) {
            resumeRef.current = null;
            audio.currentTime = resume.at;
            if (resume.play) audio.play().catch(() => setPlaying(false));
          }
        }}
        onError={(e) => {
          // Most likely the signed URL expired: take a fresh one and pick up here. The place is
          // still the earlier one when the audio had not got back to it yet.
          resumeRef.current ??= { at: e.currentTarget.currentTime || time, play: playing };
          setIsBroken(true);
          // One that was read since is tried first.
          if (track.url === source.url && refreshesRef.current < MAX_URL_REFRESHES) renew();
        }}
      />
      <button
        type="button"
        onClick={playing ? pause : play}
        className="flex items-center justify-center rounded-full bg-blue-dark-sky text-white size-9 shrink-0"
        aria-label={playing ? i18next.t("g.pause") : i18next.t("g.play")}
      >
        {playing ? <UilPause className="size-5" aria-hidden={true} /> : <UilPlay className="size-5" aria-hidden={true} />}
      </button>
      <div className="flex-1 min-w-[10rem] flex items-center gap-2">
        <span className="tabular-nums opacity-60">{formatTime(time)}</span>
        <input
          type="range"
          min={0}
          max={Math.max(1, Math.floor(duration))}
          step={1}
          value={Math.floor(time)}
          onChange={(e) => {
            const audio = audioRef.current;
            if (audio) audio.currentTime = Number(e.target.value);
          }}
          className="flex-1 accent-blue-dark-sky"
          aria-label={i18next.t("listen.seek")}
        />
        <span className="tabular-nums opacity-60">{formatTime(duration)}</span>
      </div>
      <button
        type="button"
        className="tabular-nums rounded-md border border-[--border-color] px-2 py-0.5"
        aria-label={i18next.t("listen.speed")}
        onClick={() => {
          const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
          setSpeed(next);
          if (audioRef.current) audioRef.current.playbackRate = next;
        }}
      >
        {speed}x
      </button>
      {tracks.length > 1 && (
        <div className="flex gap-1" role="group" aria-label={i18next.t("listen.language")}>
          {tracks.map((t) => (
            <button
              key={t.lang}
              type="button"
              aria-pressed={t.lang === track.lang}
              onClick={() => {
                if (t.lang === track.lang) return;
                // The element pauses itself on a new source; carry the playing state over.
                resumeRef.current = { at: 0, play: playing };
                setLang(t.lang);
              }}
              className={`rounded-md px-2 py-0.5 border ${
                t.lang === track.lang
                  ? "border-blue-dark-sky text-blue-dark-sky"
                  : "border-[--border-color] opacity-75"
              }`}
            >
              {languageName(t.lang, locale)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
