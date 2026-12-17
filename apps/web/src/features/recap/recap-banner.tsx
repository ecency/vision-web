"use client";

import { getRecapQueryOptions } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import { UilTimes } from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import * as ls from "@/utils/local-storage";
import { isRecapSeason, latestRecapYear } from "./season";

const DISMISSED_KEY = "recap_banner_closed";

/** Bar heights (percent) for the decorative month strip: a year with a December high. */
const SKYLINE = [35, 50, 40, 65, 45, 55, 70, 40, 60, 50, 75, 45, 55, 65, 50, 80, 60, 45, 70, 55, 85, 100, 60, 50];

/**
 * "Your year is ready", at the top of the feed for the signed-in reader, from
 * the season's opening to mid January. Only when they have a recap (a hidden
 * one counts: it is still theirs to open). Closing it hides it for that year,
 * for that account only.
 */
export function RecapBanner() {
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;
  // decided in the browser: the date is the reader's now, never a cached page's
  // tied to the account it was decided for, so a switch never shows the last
  // account's choice for a moment
  const [shown, setShown] = useState<{ year: number; for: string } | null>(null);
  const year = shown && shown.for === username ? shown.year : null;

  useEffect(() => {
    const check = () => {
      const y = latestRecapYear();
      setShown(username && isRecapSeason() && ls.get(`${DISMISSED_KEY}_${username}`) !== y ? { year: y, for: username } : null);
    };
    check();
    // a feed left open across the opening (or a dismissal in another tab) is seen on return
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [username]);

  const { data } = useQuery({ ...getRecapQueryOptions(year ?? 0, username), enabled: !!year && !!username });
  const has = data?.status === "ok" || (data?.status === "unavailable" && data.reason === "hidden");
  if (!year || !username || !has) return null;

  return (
    // the same frame as the Advent banner above it (radius, spacing, type, button, close),
    // in the recap's colours, with a strip of month bars where Advent hangs its lights
    <div className="relative mb-4 overflow-hidden rounded-[0.875rem] bg-gradient-to-r from-[#081c36] to-[#2d5aa0] text-white">
      <div aria-hidden="true" className="absolute inset-x-3 top-2 flex h-4 items-end justify-between">
        {SKYLINE.map((h, i) => (
          <span
            key={i}
            className={`w-1.5 rounded-full ${i === SKYLINE.length - 3 ? "bg-[#ffc46b]" : "bg-[#5d82bd]"}`}
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
      <button
        type="button"
        aria-label={i18next.t("recap.banner-dismiss")}
        onClick={() => {
          ls.set(`${DISMISSED_KEY}_${username}`, year);
          setShown(null);
        }}
        className="absolute right-1.5 top-1.5 z-10 flex rounded-full border-0 bg-[#ffffff]/[0.12] p-1 text-white"
      >
        <UilTimes className="size-4" aria-hidden />
      </button>
      <div className="relative flex flex-wrap items-center justify-between gap-3 px-3.5 pb-3.5 pt-7 text-sm">
        <span>
          <b className="block text-base font-semibold">{i18next.t("recap.banner-title", { year })}</b>
          {i18next.t("recap.banner-text")}
        </span>
        <Link
          href={`/@${username}/recap/${year}`}
          className="inline-block rounded-[0.625rem] bg-[#2d6dcc] px-[1.125rem] py-2.5 text-[0.9375rem] font-semibold text-white shadow-[0_3px_0_#1d4f9c] hover:text-white focus:text-white hover:no-underline active:translate-y-0.5 active:shadow-[0_1px_0_#1d4f9c]"
        >
          {i18next.t("recap.banner-open")}
        </Link>
      </div>
    </div>
  );
}
