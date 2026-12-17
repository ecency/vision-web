import { getRecapRequest } from "@ecency/sdk";
import i18next from "i18next";
import { ImageResponse } from "next/og";
import React from "react";
import { initI18next } from "@/features/i18n";
import { buildCacheControlHeader } from "@/features/next-middleware/cache-policy";

/**
 * The image a shared recap link shows, as a feed card (1200x630) or a story
 * (1080x1920). Drawn from the PUBLIC recap only, so it never carries rewards
 * or Points, and a hidden or missing recap draws no figures at all.
 *
 * Cached for minutes, like the recap answer, so a recap its owner hides stops
 * showing soon after.
 */
export type RecapCardFormat = "feed" | "story";

const SIZES: Record<RecapCardFormat, { width: number; height: number }> = {
  feed: { width: 1200, height: 630 },
  story: { width: 1080, height: 1920 }
};

const NAVY = "#081c36";
const BLUE = "#2d5aa0";
const AMBER = "#ffc46b";
const SOFT = "#c4d5ef";

const CACHE = buildCacheControlHeader({ tier: "static", sMaxAge: 300, staleWhileRevalidate: 300 }, false);
const count = (n: number) => n.toLocaleString("en-US");

export async function renderRecapShareCard(account: string, year: number, format: RecapCardFormat) {
  const [lookup] = await Promise.all([
    getRecapRequest(year, account).catch(() => null),
    initI18next()
  ]);
  if (!lookup) {
    return new Response(null, { status: 503, headers: { "retry-after": "60", "cache-control": "no-store" } });
  }
  const recap = lookup.status === "ok" ? lookup.recap : null;
  const size = SIZES[format];
  const story = format === "story";
  const figures = recap
    ? [
        { label: i18next.t("recap.posts"), value: recap.posts },
        { label: i18next.t("recap.comments"), value: recap.comments },
        { label: i18next.t("recap.waves"), value: recap.waves },
        { label: i18next.t("recap.new-followers"), value: recap.newFollowers }
      ].filter((f) => f.value > 0)
    : [];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: BLUE,
          color: "#fff",
          fontFamily: "sans-serif",
          padding: story ? "120px 80px" : "56px 64px"
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: story ? 34 : 26, fontWeight: 700, letterSpacing: 4, color: "#d5e2f7" }}>
            {`ECENCY · HIVE RECAP ${year}`}
          </div>
          <div style={{ fontSize: story ? 64 : 44, fontWeight: 800, marginTop: 20 }}>{`@${account}`}</div>
          {recap && (
            <div style={{ display: "flex", flexDirection: "column", marginTop: story ? 80 : 24 }}>
              <div style={{ fontSize: story ? 150 : 96, fontWeight: 900, lineHeight: 1 }}>{count(recap.words)}</div>
              <div style={{ fontSize: story ? 44 : 30, fontWeight: 600, color: AMBER }}>
                {i18next.t("recap.words-line")}
              </div>
            </div>
          )}
        </div>
        {recap && (
          <div style={{ display: "flex", flexDirection: story ? "column" : "row", gap: story ? 40 : 32 }}>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                background: NAVY,
                borderRadius: 24,
                padding: story ? "40px 48px" : "24px 32px",
                flex: 1
              }}
            >
              <div style={{ fontSize: story ? 30 : 22, color: SOFT }}>
                {i18next.t("recap.persona-eyebrow-visitor", { year })}
              </div>
              <div style={{ fontSize: story ? 80 : 52, fontWeight: 900, color: AMBER }}>
                {i18next.t(`recap.persona-${recap.persona}`)}
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: story ? "row" : "column", flexWrap: "wrap", gap: 12, flex: 1 }}>
              {figures.map((f) => (
                <div key={f.label} style={{ display: "flex", fontSize: story ? 40 : 28, gap: 12 }}>
                  <span style={{ fontWeight: 800 }}>{count(f.value)}</span>
                  <span style={{ color: SOFT }}>{f.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        <div style={{ fontSize: story ? 34 : 24, color: SOFT }}>{`ecency.com/@${account}/recap/${year}`}</div>
      </div>
    ),
    { ...size, headers: { "cache-control": CACHE } }
  );
}
