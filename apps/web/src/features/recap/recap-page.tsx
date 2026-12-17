"use client";

import { getRecapQueryOptions } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import i18next from "i18next";
import Link from "next/link";
import React from "react";
import { Button } from "@ui/button";
import { Spinner } from "@ui/spinner";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useOwnerRecap } from "./recap-api";
import { RecapUnavailable } from "./recap-unavailable";
import { RecapView } from "./recap-view";
import { recapYears } from "./season";

/** Year chips: the archive of an account's recaps. */
export function RecapYears({ base, year }: { base: string; year: number }) {
  return (
    <nav aria-label={i18next.t("recap.years")} className="flex flex-wrap gap-2">
      {recapYears().map((y) => (
        <Link
          key={y}
          href={`${base}/${y}`}
          aria-current={y === year ? "page" : undefined}
          className={`rounded-full px-4 py-1.5 text-sm font-semibold hover:no-underline ${
            y === year ? "bg-[#2d6dcc] text-white" : "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200"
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

/**
 * One account's recap of a year, for whoever is looking. The owner gets their
 * own answer (rewards, Points, the hidden flag, and the recap even when they
 * hid it); everyone else gets the public one.
 */
export function AccountRecapPage({ username, year }: { username: string; year: number }) {
  const { activeUser } = useActiveAccount();
  const isOwner = activeUser?.username === username;
  const owner = useOwnerRecap(year, username, isOwner);
  const pub = useQuery({ ...getRecapQueryOptions(year, username), enabled: !isOwner || owner.isError });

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
  } else if (pub.data?.status === "ok") {
    body = <RecapView meta={pub.data.meta} recap={pub.data.recap} rewards={null} isOwner={isOwner} />;
  } else if (pub.data?.status === "unavailable") {
    body = <RecapUnavailable reason={pub.data.reason} name={username} year={year} />;
  } else if (pub.isError) {
    body = <Failed retry={() => pub.refetch()} />;
  } else {
    body = <Loading />;
  }

  return (
    <div className="flex flex-col gap-4 py-4">
      <RecapYears base={`/@${username}/recap`} year={year} />
      {body}
    </div>
  );
}
