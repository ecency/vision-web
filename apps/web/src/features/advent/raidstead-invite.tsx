"use client";

import Link from "next/link";
import i18next from "i18next";
import { useQuery } from "@tanstack/react-query";
import { createApi } from "@ecency/raidstead";
import { EcencyConfigManager } from "@/config";
import { RAIDSTEAD_API } from "@/features/raidstead/api-base";
import { PLAY_DAYS, SEASON_DAYS } from "@/features/raidstead/game";
import { AdventQueryKeys } from "./query-keys";

// public: the calendar needs no session
const api = createApi({ base: RAIDSTEAD_API, token: () => null });

/// A card inviting Advent visitors into Raidstead: the start time before the
/// season opens, "on now" once it runs, by the game's own calendar. Nothing while
/// the calendar is unknown, or where Raidstead is turned off (then the game server
/// is not asked at all).
export function RaidsteadInvite() {
  return (
    <EcencyConfigManager.Conditional condition={({ visionFeatures }) => visionFeatures.raidstead.enabled}>
      <Card />
    </EcencyConfigManager.Conditional>
  );
}

const SEASON_MS = SEASON_DAYS * 86_400_000;

function Card() {
  const { data: cal, isError } = useQuery({
    queryKey: AdventQueryKeys.raidsteadCalendar(),
    queryFn: () => api.calendar(),
    staleTime: 60_000,
    retry: false,
    // An open page asks again now and then; each minute from the last raid day on,
    // so it turns to "about to start", then to "on" when the next season opens.
    refetchInterval: (q) => (q.state.data && (q.state.data.resting || q.state.data.day >= PLAY_DAYS) ? 60_000 : 15 * 60_000)
  });
  // a refresh that failed: the last answer may be out of date, so show nothing until one succeeds
  if (!cal || isError || cal.season < 1) return null;
  // The server sends the season running now: on its quiet days, the next one is
  // a season length after this one's start.
  const next = Date.parse(cal.startsAt) + SEASON_MS;
  const soon = cal.resting && Number.isFinite(next);
  const lang = i18next.language || undefined;
  return (
    <div className="adv-card" data-testid="advent-raidstead">
      <div className="adv-row">
        <h3>{soon ? i18next.t("advent.raidstead-soon", { n: cal.season + 1 }) : i18next.t("advent.raidstead-on", { n: cal.season })}</h3>
        <Link href="/raidstead" className="adv-btn">
          {i18next.t("advent.raidstead-cta")}
        </Link>
      </div>
      {soon && (
        <span className="adv-muted">
          {i18next.t("advent.raidstead-soon-when", {
            time: new Date(next).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" })
          })}
        </span>
      )}
    </div>
  );
}
