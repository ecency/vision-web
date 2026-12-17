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
    <div className="relative mb-4 flex flex-col gap-2 rounded-2xl bg-[#081c36] p-5 pr-12 text-white sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-1">
        <strong className="text-lg">{i18next.t("recap.banner-title", { year })}</strong>
        <span className="text-sm text-[#c4d5ef]">{i18next.t("recap.banner-text")}</span>
      </div>
      <Link
        href={`/@${username}/recap/${year}`}
        className="self-start rounded-full bg-[#2d6dcc] px-5 py-2 font-semibold text-white hover:no-underline sm:self-auto"
      >
        {i18next.t("recap.banner-open")}
      </Link>
      <button
        type="button"
        aria-label={i18next.t("recap.banner-dismiss")}
        onClick={() => {
          ls.set(`${DISMISSED_KEY}_${username}`, year);
          setShown(null);
        }}
        className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center border-0 bg-transparent text-[#c4d5ef]"
      >
        <UilTimes className="size-5" />
      </button>
    </div>
  );
}
