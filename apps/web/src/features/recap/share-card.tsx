import { type AccountRecap, getRecapRequest } from "@ecency/sdk";
import i18next from "i18next";
import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import React from "react";
import defaults from "@/defaults.json";
import { initI18next } from "@/features/i18n";
import { monthName } from "./format";

/**
 * The image a shared recap link shows, as a feed card (1200x630) or a story
 * (1080x1920). Drawn from the PUBLIC recap only, so it never carries rewards
 * or Points, and a hidden or missing recap draws no figures at all.
 *
 * Cached for a minute and never served stale, so a recap its owner hides stops
 * showing on cards as soon as the recap answer itself does.
 */
export type RecapCardFormat = "feed" | "story";

const NAVY = "#081c36";
const PANEL = "#0f2b50";
const TILE = "#14335e";
const BLUE = "#2d5aa0";
const BUTTON = "#2d6dcc";
const AMBER = "#ffc46b";
const LABEL = "#9cc0f5";
const SOFT = "#bfd3ef";
const FOOT = "#d5e2f7";

const CACHE = "public, max-age=0, s-maxage=60";
const count = (n: number) => n.toLocaleString("en-US");

// Static weights: next/og cannot read the site's variable woff2. The production
// image ships public/ (not src/) and runs from the app directory.
let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 700 | 900; style: "normal" }[]> | null = null;
function loadFonts() {
  fonts ??= Promise.all(
    ([400, 700, 900] as const).map(async (weight) => ({
      name: "Inter",
      data: await readFile(join(process.cwd(), "public", "og-fonts", `inter-latin-${weight}.woff`)),
      weight,
      style: "normal" as const
    }))
  ).catch((error) => {
    fonts = null;
    throw error;
  });
  return fonts;
}

// The Ecency mark from public/assets, its class-based fills written inline (the card
// renderer does not apply an SVG's <style> rules). Read once, like the fonts.
let logo: Promise<string> | null = null;
function loadLogo() {
  logo ??= readFile(join(process.cwd(), "public", "assets", "logo-circle.svg"), "utf8")
    .then((svg) => {
      const inline = svg
        .replace(/<style>[\s\S]*?<\/style>/, "")
        .replace(/class="cls-1"/g, 'fill="url(#linear-gradient)"')
        .replace(/class="cls-2"/g, 'fill="#fff"');
      return `data:image/svg+xml;base64,${Buffer.from(inline).toString("base64")}`;
    })
    .catch((error) => {
      logo = null;
      throw error;
    });
  return logo;
}

const AVATAR_MAX_BYTES = 512 * 1024;

/** The signature of a PNG or a JPEG. Whether the rest decodes is settled by drawing it. */
export function looksLikeImage(bytes: Buffer, type: string): boolean {
  if (type === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === "image/jpeg") return bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  return false;
}

/** The body up to `max` bytes, or null past it: read in chunks, so a large answer is never buffered whole. */
async function readLimited(response: Response, max: number): Promise<Buffer | null> {
  if (!response.body) return Buffer.from(await response.arrayBuffer());
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export interface AvatarLookup {
  /** The avatar as a data URI, or null for the initial. */
  uri: string | null;
  /**
   * The initial stands in for a passing reason (timeout, network, server error, too large
   * this time): the card is not kept, so the next request tries again. False when the answer
   * is lasting (an avatar in a format the renderer cannot draw).
   */
  transient: boolean;
}

/**
 * The account's avatar as a data URI. The card falls back to its initial when the image
 * server is slow, fails, answers too much, or answers something other than a PNG or JPEG
 * (an original kept as WebP, AVIF or GIF comes back as it is). An image that only looks
 * right is caught later: renderRecapShareCard draws the card again without it.
 */
export async function loadAvatar(account: string): Promise<AvatarLookup> {
  try {
    const response = await fetch(`${defaults.imageServer}/u/${account}/avatar/medium`, {
      headers: { accept: "image/png,image/jpeg;q=0.9" },
      signal: AbortSignal.timeout(2500)
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { uri: null, transient: true };
    }
    const type = response.headers.get("content-type")?.split(";")[0].trim() ?? "";
    if (!["image/png", "image/jpeg"].includes(type)) {
      await response.body?.cancel();
      // lasting only for a real image in another format; an error page is passing
      return { uri: null, transient: !type.startsWith("image/") };
    }
    if (Number(response.headers.get("content-length") ?? 0) > AVATAR_MAX_BYTES) {
      await response.body?.cancel();
      return { uri: null, transient: true };
    }
    const bytes = await readLimited(response, AVATAR_MAX_BYTES);
    if (!bytes) return { uri: null, transient: true };
    // bytes that are not what the header says (an empty or cut body) are a passing fault
    if (!looksLikeImage(bytes, type)) return { uri: null, transient: true };
    return { uri: `data:${type};base64,${bytes.toString("base64")}`, transient: false };
  } catch {
    return { uri: null, transient: true };
  }
}

interface Tile {
  value: number;
  label: string;
  accent?: boolean;
}

/** Up to four figures, zeros left out; the streak in the accent colour. */
function tiles(recap: AccountRecap): Tile[] {
  const streak: Tile[] =
    recap.longestStreak > 1 ? [{ value: recap.longestStreak, label: i18next.t("recap.card-streak"), accent: true }] : [];
  const figures: Tile[] = [
    { value: recap.posts, label: i18next.t("recap.card-posts") },
    { value: recap.comments, label: i18next.t("recap.card-comments") },
    { value: recap.waves, label: i18next.t("recap.card-waves") },
    { value: recap.newFollowers, label: i18next.t("recap.card-followers") },
    { value: recap.activeDays, label: i18next.t("recap.card-active-days") }
  ];
  return figures
    .filter((t) => t.value > 0)
    .slice(0, 4 - streak.length)
    .concat(streak);
}

/** The line under the persona: the account's best ranking, else its words. */
function highlight(recap: AccountRecap): string {
  const best = (["comments", "posts", "waves", "words"] as const)
    .map((m) => ({ m, p: recap.topPercent[m] }))
    .filter((x): x is { m: "comments" | "posts" | "waves" | "words"; p: number } => !!x.p && x.p <= 25)
    .sort((a, b) => a.p - b.p)[0];
  if (best) return `${i18next.t("recap.top-percent", { percent: best.p })} ${i18next.t(`recap.top-percent-${best.m}`)}`;
  return recap.words > 0 ? i18next.t("recap.card-words", { n: count(recap.words) }) : "";
}

/** Jan..Dec as the narrowest month names (J F M ...), in the reader's language. */
function monthLetters(): string[] {
  const fmt = new Intl.DateTimeFormat(i18next.language || "en-US", { month: "narrow", timeZone: "UTC" });
  return Array.from({ length: 12 }, (_, m) => fmt.format(new Date(Date.UTC(2024, m, 1))));
}

/** The signature graphic: the year's activity month by month, the busiest in amber. */
function Skyline({ recap, story }: { recap: AccountRecap; story: boolean }) {
  const s = (feed: number, tall: number) => (story ? tall : feed);
  const max = Math.max(...recap.months);
  const busiest = recap.busiestMonth ? recap.busiestMonth - 1 : recap.months.indexOf(max);
  const room = s(76, 230);
  const letters = monthLetters();
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        background: PANEL,
        borderRadius: s(20, 32),
        padding: s(18, 40),
        gap: s(10, 24),
        width: "100%"
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: s(14, 30), fontWeight: 700, letterSpacing: s(1.1, 2.4), color: LABEL }}>
        <span>{i18next.t("recap.card-activity").toUpperCase()}</span>
        {recap.busiestMonth && <span style={{ color: AMBER }}>{monthName(recap.busiestMonth).toUpperCase()}</span>}
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", height: room }}>
        {recap.months.map((n, i) => (
          <div
            key={i}
            style={{
              display: "flex",
              width: s(16, 42),
              height: max > 0 ? Math.max(s(6, 12), Math.round((n / max) * room)) : s(6, 12),
              borderRadius: s(8, 21),
              background: i === busiest && max > 0 ? AMBER : BUTTON
            }}
          />
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: s(12, 26), color: SOFT }}>
        {letters.map((l, i) => (
          <span key={i} style={{ display: "flex", width: s(16, 42), justifyContent: "center" }}>
            {l}
          </span>
        ))}
      </div>
    </div>
  );
}

function Rings({ story }: { story: boolean }) {
  const w = story ? 1080 : 1200;
  const h = story ? 1920 : 630;
  const radii = story ? [430, 620, 810] : [300, 455, 610];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: "absolute", left: 0, top: 0 }}>
      {radii.map((r) => (
        <circle key={r} cx={w} cy={0} r={r} fill="none" stroke="#6ea2ea" strokeOpacity={0.12} strokeWidth={2} />
      ))}
    </svg>
  );
}

interface Art {
  avatar: string | null;
  logo: string | null;
}

function Card({
  account,
  year,
  recap,
  story,
  art
}: {
  account: string;
  year: number;
  recap: AccountRecap | null;
  story: boolean;
  art: Art;
}) {
  const s = (feed: number, tall: number) => (story ? tall : feed);
  const persona = recap ? i18next.t(`recap.persona-${recap.persona}`) : i18next.t("recap.card-fallback");
  const words = persona.split(" ");
  // Inter Black runs about 0.62em a letter: the longest word must fit the column.
  const longest = Math.max(...words.map((w) => w.length));
  const column = story ? 888 : 620;
  const personaSize = Math.min(story ? 140 : 84, Math.floor(column / (longest * 0.62)));
  const line = recap ? highlight(recap) : "";
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        backgroundColor: NAVY,
        backgroundImage: `radial-gradient(circle at 100% 0%, #173b66 0%, #0c2748 38%, ${NAVY} 75%)`,
        color: "#fff",
        fontFamily: "Inter"
      }}
    >
      <Rings story={story} />
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: story ? "column" : "row",
          width: "100%",
          height: "100%",
          paddingTop: s(54, 140),
          paddingBottom: s(48, 120),
          paddingLeft: s(72, 96),
          paddingRight: s(68, 96),
          gap: s(56, 56)
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: s(0, 48), ...(story ? {} : { width: 620 }) }}>
          <div style={{ display: "flex", alignItems: "center", gap: s(14, 24) }}>
            {art.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={art.avatar}
                width={s(52, 96)}
                height={s(52, 96)}
                alt=""
                style={{ borderRadius: 999, border: `${s(2, 4)}px solid ${BUTTON}`, objectFit: "cover" }}
              />
            ) : (
              <div
                style={{
                  width: s(52, 96),
                  height: s(52, 96),
                  borderRadius: 999,
                  background: BUTTON,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 900,
                  fontSize: s(22, 40)
                }}
              >
                {account.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div style={{ display: "flex", fontSize: s(24, 44), fontWeight: 700 }}>{`@${account}`}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: s(14, 28) }}>
            <div style={{ display: "flex", fontSize: s(20, 36), fontWeight: 700, letterSpacing: s(1.6, 2.9), color: LABEL }}>
              {i18next.t("recap.card-my-year", { year }).toUpperCase()}
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: story ? "column" : "row",
                flexWrap: "wrap",
                columnGap: s(20, 0),
                fontSize: personaSize,
                lineHeight: 0.95,
                fontWeight: 900,
                letterSpacing: s(-2.2, -4)
              }}
            >
              {words.map((w, i) => (
                <span key={i}>{w}</span>
              ))}
            </div>
            {line && (
              <div
                style={{
                  display: "flex",
                  // Inter Bold runs about 0.56em a character
                  fontSize: Math.min(s(26, 44), Math.floor(column / (line.length * 0.56))),
                  fontWeight: 700,
                  color: AMBER
                }}
              >
                {line}
              </div>
            )}
          </div>
          {!story && <Footer account={account} year={year} story={false} logo={art.logo} />}
        </div>
        {recap && (
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: s(14, 48), ...(story ? {} : { width: 384 }) }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: s(12, 24) }}>
              {tiles(recap).map((t) => (
                <div
                  key={t.label}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    width: s(186, 432),
                    background: t.accent ? BLUE : TILE,
                    borderRadius: s(18, 32),
                    paddingTop: s(12, 32),
                    paddingBottom: s(12, 32),
                    paddingLeft: s(18, 36),
                    paddingRight: s(18, 36)
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      // a long count shrinks to its tile (Inter Black is about 0.62em a digit)
                      fontSize: Math.min(s(34, 84), Math.floor(s(150, 360) / (count(t.value).length * 0.62))),
                      fontWeight: 900,
                      letterSpacing: s(-0.7, -1.7),
                      color: t.accent ? AMBER : "#fff"
                    }}
                  >
                    {count(t.value)}
                  </div>
                  <div style={{ display: "flex", fontSize: s(16, 30), color: t.accent ? "#e3ecfa" : SOFT }}>{t.label}</div>
                </div>
              ))}
            </div>
            <Skyline recap={recap} story={story} />
          </div>
        )}
        {story && <Footer account={account} year={year} story={true} logo={art.logo} />}
      </div>
    </div>
  );
}

function Footer({ account, year, story, logo }: { account: string; year: number; story: boolean; logo: string | null }) {
  const url = `ecency.com/@${account}/recap/${year}`;
  const mark = story ? 64 : 36;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: story ? 20 : 12, marginTop: story ? "auto" : 0 }}>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} width={mark} height={mark} alt="" />
      ) : (
        <div
          style={{
            width: mark,
            height: mark,
            borderRadius: 999,
            background: BUTTON,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontWeight: 900,
            fontSize: story ? 36 : 20
          }}
        >
          e
        </div>
      )}
      <div
        style={{
          display: "flex",
          fontSize: Math.min(story ? 36 : 20, Math.floor((story ? 800 : 540) / (url.length * 0.56))),
          fontWeight: 700,
          color: FOOT
        }}
      >
        {url}
      </div>
    </div>
  );
}

export async function renderRecapShareCard(account: string, year: number, format: RecapCardFormat) {
  const [lookup, fontData, logoData, avatar] = await Promise.all([
    getRecapRequest(year, account).catch(() => null),
    loadFonts().catch(() => null),
    loadLogo().catch(() => null),
    loadAvatar(account),
    initI18next()
  ]);
  if (!lookup) {
    return new Response(null, { status: 503, headers: { "retry-after": "60", "cache-control": "no-store" } });
  }
  const recap = lookup.status === "ok" ? lookup.recap : null;
  const story = format === "story";
  // Drawn in full before answering: an avatar or logo the renderer cannot decode fails here,
  // where the card can still be drawn again without it, not halfway through the response.
  const draw = async (art: Art) => {
    const image = new ImageResponse(<Card account={account} year={year} recap={recap} story={story} art={art} />, {
      width: story ? 1080 : 1200,
      height: story ? 1920 : 630,
      ...(fontData ? { fonts: fontData } : {})
    });
    return { bytes: await image.arrayBuffer(), art };
  };
  let drawn: { bytes: ArrayBuffer; art: Art };
  let redrawn = false;
  try {
    drawn = await draw({ avatar: avatar.uri, logo: logoData });
  } catch {
    // an avatar or logo that only looked like an image: drawn again without both
    drawn = await draw({ avatar: null, logo: null });
    redrawn = true;
  }
  // kept only when nothing passing stood in: the face, the logo, and an avatar that is
  // either drawn or lastingly out of reach (a format the renderer cannot draw)
  const whole = !!fontData && !!logoData && !redrawn && !avatar.transient;
  return new Response(drawn.bytes, {
    status: 200,
    headers: { "content-type": "image/png", "cache-control": whole ? CACHE : "no-store" }
  });
}
