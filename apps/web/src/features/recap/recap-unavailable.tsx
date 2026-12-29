import type { RecapUnavailableReason } from "@ecency/sdk";
import i18next from "i18next";
import Link from "next/link";
import React from "react";
import { latestRecapYear } from "./season";

const LINKS: Record<RecapUnavailableReason, { href: string; key: string } | null> = {
  hidden: null,
  not_eligible: { href: "/discover/communities", key: "recap.find-communities" },
  too_few_posts: { href: "/created", key: "recap.explore-posts" },
  not_found: null
};

/** Why there is no recap to show, with a way on where one helps. */
export function RecapUnavailable({
  reason,
  name,
  year,
  posts,
  kind = "account",
  isOwner = false
}: {
  reason: RecapUnavailableReason;
  name: string;
  year: number;
  posts?: number;
  kind?: "account" | "community";
  isOwner?: boolean;
}) {
  // A community has no owner to hide it and no posting of its own: anything but
  // "too few posts" reads as plain "no recap" there.
  const key = kind === "community" && reason !== "too_few_posts" ? "community-none" : reason.replace(/_/g, "-");
  // Only the owner can post something for the next one.
  const text = key === "not-eligible" && !isOwner ? "not-eligible-visitor" : key;
  // A look back at an old year: the next recap is the one after the latest.
  const next = Math.max(year, latestRecapYear()) + 1;
  const link = key === "community-none" ? null : LINKS[reason];
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl bg-gray-100 p-6 dark:bg-dark-default">
      <h3 className="m-0 text-xl font-bold">{i18next.t(`recap.${key}-title`, { name, year })}</h3>
      <p className="m-0 opacity-75">{i18next.t(`recap.${text}-text`, { name, year, posts, next })}</p>
      {link && (
        <Link href={link.href} className="font-semibold">
          {i18next.t(link.key)}
        </Link>
      )}
    </div>
  );
}
