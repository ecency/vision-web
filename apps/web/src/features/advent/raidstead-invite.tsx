"use client";

import Link from "next/link";
import i18next from "i18next";
import { useQuery } from "@tanstack/react-query";
import { createApi } from "@ecency/raidstead";
import { EcencyConfigManager } from "@/config";
import { RAIDSTEAD_API } from "@/features/raidstead/api-base";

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

function Card() {
  const { data: cal } = useQuery({
    queryKey: ["raidstead", "calendar"],
    queryFn: () => api.calendar(),
    staleTime: 60_000,
    retry: false
  });
  if (!cal || cal.season < 3) return null;
  const start = Date.parse(cal.startsAt);
  if (!Number.isFinite(start)) return null;
  const on = start <= Date.now();
  return (
    <div className="adv-card" data-testid="advent-raidstead">
      <div className="adv-row">
        <h3>{i18next.t(on ? "advent.raidstead-on" : "advent.raidstead-soon")}</h3>
        <Link href="/raidstead" className="adv-btn">
          {i18next.t("advent.raidstead-cta")}
        </Link>
      </div>
      {!on && (
        <span className="adv-muted">
          {i18next.t("advent.raidstead-soon-when", {
            time: new Date(start).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
          })}
        </span>
      )}
    </div>
  );
}
