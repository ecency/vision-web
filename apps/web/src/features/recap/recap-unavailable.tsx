import type { RecapUnavailableReason } from "@ecency/sdk";
import i18next from "i18next";
import Link from "next/link";
import React from "react";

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
  posts
}: {
  reason: RecapUnavailableReason;
  name: string;
  year: number;
  posts?: number;
}) {
  const key = reason.replace(/_/g, "-");
  const link = LINKS[reason];
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl bg-gray-100 p-6 dark:bg-dark-default">
      <h3 className="m-0 text-xl font-bold">{i18next.t(`recap.${key}-title`, { name, year })}</h3>
      <p className="m-0 opacity-75">{i18next.t(`recap.${key}-text`, { name, year, posts, next: year + 1 })}</p>
      {link && (
        <Link href={link.href} className="font-semibold">
          {i18next.t(link.key)}
        </Link>
      )}
    </div>
  );
}
