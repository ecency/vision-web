"use client";

import { getRecapQueryOptions } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import i18next from "i18next";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PREFIX } from "@/utils/local-storage";
import { QueryKeys } from "@ecency/sdk";
import { Button } from "@ui/button";
import { Spinner } from "@ui/spinner";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { noRecapReason, useOwnerRecap } from "./recap-api";
import { RecapUnavailable } from "./recap-unavailable";
import { RecapView } from "./recap-view";

/** Year chips: the archive of an account's recaps. */
export function RecapYears({ base, year, years }: { base: string; year: number; years: number[] }) {
  return (
    <nav aria-label={i18next.t("recap.years")} className="flex flex-wrap gap-2">
      {years.map((y) => (
        <Link
          key={y}
          href={`${base}/${y}`}
          aria-current={y === year ? "page" : undefined}
          className={`rounded-full px-4 py-1.5 text-sm font-semibold hover:no-underline ${
            // the colour is kept on hover and focus: the global a:hover rule would win otherwise
            y === year
              ? "bg-[#2d6dcc] text-white hover:text-white focus:text-white"
              : "bg-gray-100 text-gray-800 hover:text-gray-800 focus:text-gray-800 dark:bg-gray-800 dark:text-gray-200 dark:hover:text-gray-200 dark:focus:text-gray-200"
          }`}
        >
          {y}
        </Link>
      ))}
    </nav>
  );
}

function Loading() {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-gray-100 p-6 dark:bg-dark-default">
      <Spinner className="h-5 w-5" />
      {i18next.t("recap.loading")}
    </div>
  );
}

function Failed({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl bg-gray-100 p-6 dark:bg-dark-default">
      <h3 className="m-0 text-xl font-bold">{i18next.t("recap.error-title")}</h3>
      <p className="m-0 opacity-75">{i18next.t("recap.error-text")}</p>
      <Button onClick={retry}>{i18next.t("recap.retry")}</Button>
    </div>
  );
}

/** The account the shared session names now: a name, null when signed out, undefined when unknown. */
function sharedSession(): string | null | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(`${PREFIX}_active_user`);
    const value: unknown = raw ? JSON.parse(raw) : null;
    return typeof value === "string" ? value : null;
  } catch {
    return undefined; // storage blocked or unreadable: nothing to reconcile with
  }
}

const differs = (now: string | null | undefined, active: string | undefined) =>
  now === undefined || now === active ? undefined : now;

/**
 * The account the shared session names when it is not this tab's own: this
 * tab's store does not follow other tabs, so without it an open recap would
 * keep showing the owner's rewards after the owner left. `undefined` when the
 * sessions agree (or storage is unreadable); `null` for a logout.
 */
function useSessionElsewhere(username: string, activeUsername: string | undefined) {
  const queryClient = useQueryClient();
  // Read before the first render, so a logout or switch made while this tab was
  // on another page (its event fired before this listener existed) never lets
  // the owner read start.
  const [elsewhere, setElsewhere] = useState<string | null | undefined>(() =>
    differs(sharedSession(), activeUsername)
  );
  // A change made in THIS tab fires no storage event here: this tab's own
  // session counts again, reconciled with the shared one.
  useEffect(() => setElsewhere(differs(sharedSession(), activeUsername)), [activeUsername]);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== `${PREFIX}_active_user`) return;
      let now: string | null = null;
      try {
        const value = e.key === null ? null : e.newValue ? JSON.parse(e.newValue) : null;
        now = typeof value === "string" ? value : null;
      } catch {
        now = null;
      }
      setElsewhere(now);
      if (now !== username) {
        queryClient.removeQueries({ queryKey: [...QueryKeys.recap._prefix, "owner"] });
      }
    };
    addEventListener("storage", onStorage);
    return () => removeEventListener("storage", onStorage);
  }, [username, queryClient]);
  return elsewhere;
}

/**
 * One account's recap of a year, for whoever is looking. The owner gets their
 * own answer (rewards, Points, the hidden flag, and the recap even when they
 * hid it); everyone else gets the public one.
 */
export function AccountRecapPage({ username, year, years }: { username: string; year: number; years: number[] }) {
  const { activeUser } = useActiveAccount();
  const elsewhere = useSessionElsewhere(username, activeUser?.username);
  const isOwner = activeUser?.username === username && (elsewhere === undefined || elsewhere === username);
  const owner = useOwnerRecap(year, username, isOwner);
  const pub = useQuery({ ...getRecapQueryOptions(year, username), enabled: !isOwner });

  const noOwnRecap = noRecapReason(owner.error);

  let body: React.ReactNode;
  if (isOwner && owner.data) {
    body = (
      <RecapView
        meta={owner.data.meta}
        recap={owner.data.recap}
        rewards={owner.data.rewards}
        isOwner={true}
        hidden={owner.data.hidden}
      />
    );
  } else if (isOwner && noOwnRecap) {
    // The account and the year exist, so also "not found" means that there is nothing to recap.
    const reason = noOwnRecap === "not_found" ? "not_eligible" : noOwnRecap;
    body = <RecapUnavailable reason={reason} name={username} year={year} isOwner={true} />;
  } else if (isOwner && owner.isError) {
    // Not the public answer: for a hidden recap that would leave the owner on
    // "private" with no way to unhide it.
    body = <Failed retry={() => owner.refetch()} />;
  } else if (pub.data?.status === "ok") {
    body = <RecapView meta={pub.data.meta} recap={pub.data.recap} rewards={null} isOwner={isOwner} />;
  } else if (pub.data?.status === "unavailable") {
    body = <RecapUnavailable reason={pub.data.reason} name={username} year={year} />;
  } else if (!isOwner && pub.isError) {
    body = <Failed retry={() => pub.refetch()} />;
  } else {
    body = <Loading />;
  }

  return (
    <div className="flex flex-col gap-4 py-4">
      <RecapYears base={`/@${username}/recap`} year={year} years={years} />
      {body}
    </div>
  );
}
