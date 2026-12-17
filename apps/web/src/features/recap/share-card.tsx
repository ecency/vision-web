import { type AccountRecap, getRecapRequest } from "@ecency/sdk";
import i18next from "i18next";
import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import React from "react";
import { initI18next } from "@/features/i18n";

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
const GHOST = "#0d2546";
const TILE = "#12305a";
const BLUE = "#2d5aa0";
const BUTTON = "#2d6dcc";
const AMBER = "#ffc46b";
const LABEL = "#9cc0f5";
const SOFT = "#c4d5ef";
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

function Card({ account, year, recap, story }: { account: string; year: number; recap: AccountRecap | null; story: boolean }) {
  const s = (feed: number, tall: number) => (story ? tall : feed);
  const persona = recap ? i18next.t(`recap.persona-${recap.persona}`) : i18next.t("recap.card-fallback");
  const words = persona.split(" ");
  // Inter Black runs about 0.62em a letter: the longest word must fit the column.
  const longest = Math.max(...words.map((w) => w.length));
  const column = story ? 888 : 628;
  const personaSize = Math.min(story ? 150 : 92, Math.floor(column / (longest * 0.62)));
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        backgroundColor: NAVY,
        backgroundImage: `radial-gradient(circle, rgba(156,192,245,0.14) ${s(2, 3)}px, transparent ${s(2.2, 3.3)}px)`,
        backgroundSize: `${s(32, 48)}px ${s(32, 48)}px`,
        color: "#fff",
        fontFamily: "Inter"
      }}
    >
      <div
        style={{
          position: "absolute",
          display: "flex",
          ...(story ? { right: -60, bottom: 120 } : { left: -24, bottom: -70 }),
          fontSize: s(300, 460),
          lineHeight: story ? 0.8 : 1,
          fontWeight: 900,
          letterSpacing: s(-15, -23),
          color: GHOST
        }}
      >
        {String(year)}
      </div>
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: story ? "column" : "row",
          width: "100%",
          height: "100%",
          paddingTop: s(64, 140),
          paddingBottom: s(64, 120),
          paddingLeft: s(72, 96),
          paddingRight: s(72, 96),
          gap: s(56, 56)
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: s(0, 56), ...(story ? {} : { flex: 1 }) }}>
          <div style={{ display: "flex", alignItems: "center", gap: s(14, 24) }}>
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
            <div style={{ display: "flex", fontSize: s(24, 44), fontWeight: 700 }}>{`@${account}`}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: s(16, 32) }}>
            <div style={{ display: "flex", fontSize: s(20, 36), fontWeight: 700, letterSpacing: s(1.6, 2.9), color: LABEL }}>
              {i18next.t("recap.card-my-year", { year }).toUpperCase()}
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: story ? "column" : "row",
                flexWrap: "wrap",
                columnGap: s(22, 0),
                fontSize: personaSize,
                lineHeight: 0.95,
                fontWeight: 900,
                letterSpacing: s(-2.5, -4.5)
              }}
            >
              {words.map((w, i) => (
                <span key={i}>{w}</span>
              ))}
            </div>
            {recap && highlight(recap) && (
              <div style={{ display: "flex", fontSize: s(26, 44), fontWeight: 700, color: AMBER }}>{highlight(recap)}</div>
            )}
          </div>
          {!story && <Footer account={account} year={year} story={false} />}
        </div>
        {recap && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignContent: "center",
              width: s(372, 888),
              gap: s(12, 24)
            }}
          >
            {tiles(recap).map((t) => (
              <div
                key={t.label}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  width: s(180, 432),
                  background: t.accent ? BLUE : TILE,
                  borderRadius: s(18, 32),
                  padding: s(16, 36)
                }}
              >
                <div
                  style={{
                    display: "flex",
                    // a long count shrinks to its tile (Inter Black is about 0.62em a digit)
                    fontSize: Math.min(s(40, 88), Math.floor(s(148, 360) / (count(t.value).length * 0.62))),
                    fontWeight: 900,
                    letterSpacing: s(-0.8, -1.8),
                    color: t.accent ? AMBER : "#fff"
                  }}
                >
                  {count(t.value)}
                </div>
                <div style={{ display: "flex", fontSize: s(17, 32), color: t.accent ? "#e3ecfa" : SOFT }}>{t.label}</div>
              </div>
            ))}
          </div>
        )}
        {story && <Footer account={account} year={year} story={true} />}
      </div>
    </div>
  );
}

function Footer({ account, year, story }: { account: string; year: number; story: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: story ? 20 : 12, marginTop: story ? "auto" : 0 }}>
      <div
        style={{
          width: story ? 64 : 36,
          height: story ? 64 : 36,
          borderRadius: story ? 16 : 9,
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
      <div style={{ display: "flex", fontSize: story ? 36 : 20, fontWeight: 700, color: FOOT }}>
        {`ecency.com/@${account}/recap/${year}`}
      </div>
    </div>
  );
}

export async function renderRecapShareCard(account: string, year: number, format: RecapCardFormat) {
  const [lookup, fontData] = await Promise.all([
    getRecapRequest(year, account).catch(() => null),
    loadFonts().catch(() => null),
    initI18next()
  ]);
  if (!lookup) {
    return new Response(null, { status: 503, headers: { "retry-after": "60", "cache-control": "no-store" } });
  }
  const recap = lookup.status === "ok" ? lookup.recap : null;
  const story = format === "story";
  return new ImageResponse(<Card account={account} year={year} recap={recap} story={story} />, {
    width: story ? 1080 : 1200,
    height: story ? 1920 : 630,
    ...(fontData ? { fonts: fontData } : {}),
    // drawn in the fallback face: shown, but never kept
    headers: { "cache-control": fontData ? CACHE : "no-store" }
  });
}
